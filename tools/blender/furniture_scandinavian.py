"""Furniture style "scandinavian": light oak, white lacquer, soft blue-grey wool.

13 pieces, two designs (a, b) each. Tapered round legs, rounded corners, spindle
backs. Blender space, metres, front = -Y, origin at the floor centre (desk
lamps: centre of the underside). Slots: primary (oak), secondary (white lacquer),
accent (wool). Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, PLAN, SEAT, TOP, bar, book, circle, desk_anchors, fillet,
                                       pad, piping, ring, round_rect, shell, slab, spline, surfaces)
from kit import Model, mat

STYLE = "scandinavian"
MATS = {
    "primary": mat("#e0bd8c", "wood", 1.0),
    "secondary": mat("#f4f2ec", None, rough=0.42),
    "accent": mat("#a3b4b8", "fabric", 0.25),
    "shade": mat("#fbf3e4", "fabric", 0.25, emit="#ffdcae", emit_strength=0.8),
}
OAK, WHITE, WOOL = "primary", "secondary", "accent"
DARK = "#4a463f"                       # tint of shadow gaps and finger holes
BOOKS = ("#8fa3a8", "#d9cdb8", "#c98f72", "#5f7480", "#e9e2d2", "#a9b59c", "#d7b46a", "#3f4a52", "#b9c4c6", "#efe9dd", "#7d8f7a", "#cfa79a")


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- parts (also used by other styles) ----------
def leg(m, top, foot, r0, r1, mat=OAK, n=12, tip=None, col=None):
    """Round tapered leg with level ends, so that a splayed foot stands flat.
    tip = (length fraction, material): the lower end is made of another material."""
    def piece(t0, t1, mt):
        rows = []
        for t in (t1, t0):                         # bottom ring first
            c = [a + (b - a) * t for a, b in zip(top, foot)]
            rows.append((c, r0 + (r1 - r0) * t))
        (a, ra), (b, rb) = rows
        k = min(0.004 / max(b[2] - a[2], 0.01), 0.3)
        low = [p + (q - p) * k for p, q in zip(a, b)]
        V, F = [], []
        for c, r in ((a, ra * 0.78), (low, ra), (b, rb)):
            V += [(c[0] + r * math.cos(2 * math.pi * i / n), c[1] + r * math.sin(2 * math.pi * i / n), c[2]) for i in range(n)]
        for k in (0, 1):
            F += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
        F += [tuple(range(n))[::-1], tuple(range(2 * n, 3 * n))]
        m.add(V, F, mt, col, grain=2)
    if tip:
        piece(0, 1 - tip[0], mat)
        piece(1 - tip[0], 1, tip[1])
    else:
        piece(0, 1, mat)


def legs(m, x, y, z, sx, sy, r0=0.024, r1=0.014, **kw):
    """Four mirrored legs: (x, y) at height z, splayed outwards by (sx, sy)."""
    for a in (-1, 1):
        for b in (-1, 1):
            leg(m, (a * x, b * y, z), (a * (x + sx), b * (y + sy), 0), r0, r1, **kw)


def superellipse(w, d, e=2.6, n=48):
    def p(c):
        return math.copysign(abs(c) ** (2 / e), c)
    return [(w / 2 * p(math.cos(2 * math.pi * i / n)), d / 2 * p(math.sin(2 * math.pi * i / n))) for i in range(n)]


def knob(m, loc, r=0.015, mat=OAK, col=None):
    """Small turned knob on a front face."""
    m.lathe([(r * 0.55, -0.002), (r * 0.5, 0.01), (r, 0.017), (r * 0.85, 0.026), (0, 0.028)], loc, (90, 0, 0), n=10, mat=mat, col=col)


def row(m, x0, x1, y, z, hmax, depth, cols=BOOKS, lean=True):
    """Standing books from x0 to x1; the last one leans on the others."""
    R, x = m.rng, x0
    end = x1 - (0.1 if lean else 0)
    while True:
        w = R.uniform(0.02, 0.05)
        if x + w > end:
            break
        book(m, w - 0.001, depth * R.uniform(0.72, 0.95), hmax * R.uniform(0.66, 0.95), (x, y + R.uniform(0, 0.012), z), col=R.choice(cols))
        x += w
    if lean:
        a, h = R.uniform(9, 14), hmax * 0.78
        book(m, 0.028, depth * 0.85, h, (x + h * math.sin(math.radians(a)), y + 0.004, z), (0, -a, 0), R.choice(cols))


def stack(m, x, y, z, n, w=0.23, d=0.16, cols=BOOKS):
    """Lying books with the spine to the front (y = front edge). Returns the height."""
    R = m.rng
    for _ in range(n):
        t, col = R.uniform(0.022, 0.038), R.choice(cols)
        ww, dd = w * R.uniform(0.85, 1), d * R.uniform(0.88, 1)
        with m.at((x, y + d / 2, z), (0, 0, R.uniform(-6, 6))):
            for k in (0, 1):
                m.box((ww, dd, 0.004), (0, 0, 0.002 + k * (t - 0.004)), mat="paint", col=col, r=0)
            m.box((ww, 0.004, t - 0.008), (0, -dd / 2 + 0.002, t / 2), mat="paint", col=col, r=0)
            m.box((ww - 0.012, dd - 0.012, t - 0.008), (0, 0.002, t / 2), mat="paint", col="#ece4d3", r=0)
        z += t
    return z


def vase(m, loc, h, r, col, mat="paint", n=14):
    m.lathe([(0, 0), (r * 0.6, 0), (r, h * 0.3), (r * 0.9, h * 0.55), (r * 0.35, h * 0.8), (r * 0.42, h), (r * 0.3, h), (0, h * 0.85)], loc, n=n, mat=mat, col=col)


def castors(m, R, n=5, mat=WHITE, col=None):
    for i in range(n):
        with m.at(rot=(0, 0, 90 + 360 / n * i)):
            m.cyl(0.028, 0.036, (0, -R, 0.028), AXIS["x"], n=10, bev=0.009, mat=mat, col=col)
            m.cyl(0.008, 0.035, (0, -R, 0.062), n=6, bev=0.002, mat=mat, col=col)


def wood_star(m, top, R=0.29):
    """Five oak spokes on a white hub with castors."""
    for i in range(5):
        with m.at(rot=(0, 0, 90 + 72 * i)):
            m.tube([(0, -0.03, 0.115), (0, -R * 0.6, 0.1), (0, -R - 0.012, 0.076)], [0.024, 0.021, 0.015], n=8, mat=OAK)
    castors(m, R, col="#b9b8b4")
    m.lathe([(0, 0.075), (0.04, 0.075), (0.046, 0.085), (0.046, 0.14), (0.026, 0.16), (0.026, 0.25), (0.017, 0.255), (0.017, top), (0, top)], n=14, mat=WHITE)


def lined_top(m, outline, inner, z=TOP):
    """White linoleum surface let into an oak board."""
    slab(m, outline, z - 0.002, 0.028, OAK, r=0.007)
    slab(m, inner, z, 0.012, WHITE, r=0.0015, seg=1)


# ---------- desks ----------
def desk_a():
    """White inlaid top with an oak edge on four splayed legs, one hung oak drawer."""
    m = model("desk_a")
    lined_top(m, round_rect(1.84, 0.9, 0.1, 5), round_rect(1.80, 0.86, 0.082, 5))
    legs(m, 0.76, 0.33, 0.72, 0.09, 0.07, 0.029, 0.016)
    for s in (-1, 1):
        m.box((0.024, 0.62, 0.06), (s * 0.765, 0, 0.69), mat=OAK, r=0.005)
        m.box((1.5, 0.024, 0.05), (0, s * 0.335, 0.695), mat=OAK, r=0.005)
    m.box((0.42, 0.52, 0.12), (0.5, -0.12, 0.655), mat=WHITE, r=0.012, seg=2)
    m.box((0.40, 0.02, 0.1), (0.5, -0.385, 0.655), mat=OAK, r=0.006)
    knob(m, (0.5, -0.395, 0.655), 0.017, WHITE)
    m.box((0.9, 0.11, 0.05), (-0.2, 0.26, 0.655), mat=WHITE, r=0.01)          # cable tray
    desk_anchors(m, -0.45, spots=((-0.7, -0.22), (0.7, -0.22), (-0.7, 0.22), (0.7, 0.22), (-0.42, 0.02), (0.42, 0.02)))
    return m


def desk_b():
    """Oak top with a raised gallery round the back, white legs dipped in oak."""
    m = model("desk_b")
    w, d, r = 1.9, 0.9, 0.2
    slab(m, round_rect(w, d, r, 6), TOP, 0.028, OAK, r=0.008)
    rim = fillet([(-w / 2 + 0.012, -0.02), (-w / 2 + 0.012, d / 2 - 0.012), (w / 2 - 0.012, d / 2 - 0.012), (w / 2 - 0.012, -0.02)], r - 0.012, 6)
    with m.at((0, 0, TOP + 0.033), PLAN):
        shell(m, rim, 0.074, 0.016, OAK, e=0.005, cr=0.035, nu=1)
    legs(m, 0.74, 0.29, 0.724, 0.1, 0.09, 0.028, 0.016, mat=WHITE, tip=(0.3, OAK))
    m.box((1.4, 0.03, 0.05), (0, 0.27, 0.698), mat=WHITE, r=0.005)
    for s in (-1, 1):
        m.box((0.36, 0.56, 0.125), (s * 0.53, -0.09, 0.66), mat=WHITE, r=0.012, seg=2)
        m.box((0.335, 0.016, 0.098), (s * 0.53, -0.375, 0.66), mat=WHITE, r=0.005)
        knob(m, (s * 0.53, -0.382, 0.66), 0.016)
    # small shelf on the gallery for pens
    m.box((0.42, 0.13, 0.014), (-0.55, 0.365, TOP + 0.075), mat=WHITE, r=0.005)
    m.box((0.014, 0.12, 0.07), (-0.35, 0.367, TOP + 0.035), mat=WHITE, r=0.003)
    desk_anchors(m, -0.45, spots=((-0.7, -0.2), (0.7, -0.2), (-0.72, 0.12), (0.7, 0.22), (-0.44, 0.02), (0.45, 0.02)))
    return m


def desk_lead_a():
    """Large oak top on a white drawer chest and a pair of legs, felt writing mat."""
    m = model("desk_lead_a")
    w, d = 2.3, 1.05
    slab(m, round_rect(w, d, 0.13, 6), TOP, 0.034, OAK, r=0.01)
    x, pw = -0.8, 0.5
    m.box((pw, 0.84, 0.56), (x, 0, 0.437), mat=WHITE, r=0.022, seg=2)
    z = 0.695
    for i, h in enumerate((0.13, 0.17, 0.2)):
        m.box((pw - 0.05, 0.022, h), (x, -0.425, z - h / 2), mat=OAK, r=0.007, grain=0, jitter=0.07)
        for s in (-1, 1):
            knob(m, (x + s * 0.12, -0.436, z - h / 2), 0.016, WHITE)
        z -= h + 0.012
    for a in (-1, 1):
        for b in (-1, 1):
            leg(m, (x + a * 0.19, b * 0.34, 0.165), (x + a * 0.215, b * 0.38, 0), 0.024, 0.015)
            if a > 0:
                leg(m, (0.88, b * 0.36, 0.72), (0.98, b * 0.44, 0), 0.032, 0.018)
    m.box((0.05, 0.86, 0.045), (0.885, 0, 0.7), mat=OAK, r=0.008)
    m.tube([(0.94, -0.4, 0.3), (0.94, 0.4, 0.3)], 0.012, mat=OAK)
    for k in range(3):                                    # slatted modesty panel
        m.box((1.46, 0.016, 0.085), (0.17, 0.35, 0.655 - 0.1 * k), mat=OAK, r=0.005, jitter=0.08)
    for px in (-0.35, 0.72):
        m.box((0.03, 0.018, 0.34), (px, 0.366, 0.565), mat=WHITE, r=0.004)
    pad(m, (1.0, 0.46, 0.008), (0.05, -0.255, TOP + 0.004), r=0.003, crown=0, grid=(1, 1), rs=1)
    desk_anchors(m, -d / 2, back=0.2, key_z=TOP + 0.008, spots=((-0.92, -0.25), (0.92, -0.25), (-0.92, 0.22), (0.92, 0.22), (-0.62, 0.0), (0.66, 0.0), (-0.55, 0.36), (0.55, 0.36)))
    return m


def desk_lead_b():
    """Soft oval white top on two oak sawhorses with a spindle screen."""
    m = model("desk_lead_b")
    lined_top(m, superellipse(2.4, 1.1, 4.5, 56), superellipse(2.35, 1.05, 4.5, 56))
    for s in (-1, 1):
        x = s * 0.72
        m.box((0.07, 0.86, 0.05), (x, 0, 0.695), mat=OAK, r=0.012, seg=2)
        for b in (-1, 1):
            for a in (-1, 1):
                leg(m, (x + a * 0.018, b * 0.31, 0.69), (x + a * 0.17, b * 0.41, 0), 0.022, 0.015)
            m.tube([(x - 0.105, b * 0.366, 0.3), (x + 0.105, b * 0.366, 0.3)], 0.011, mat=OAK)
        m.tube([(x, -0.366, 0.3), (x, 0.366, 0.3)], 0.011, mat=OAK)
        m.box((0.3, 0.5, 0.08), (x - s * 0.21, -0.1, 0.682), mat=WHITE, r=0.012, seg=2)
        m.box((0.28, 0.014, 0.06), (x - s * 0.21, -0.352, 0.68), mat=WHITE, r=0.004)
        knob(m, (x - s * 0.21, -0.358, 0.68), 0.013)
    for z in (0.36, 0.67):
        m.tube([(-0.72, 0.33, z), (0.72, 0.33, z)], 0.014, mat=OAK)
    for k in range(17):
        x = -0.6 + 0.075 * k
        m.tube([(x, 0.33, 0.36), (x, 0.33, 0.67)], 0.0075, n=6, cap=False, mat=OAK)
    desk_anchors(m, -0.55, back=0.22, spots=((-0.95, -0.24), (0.95, -0.24), (-0.95, 0.18), (0.95, 0.18), (-0.6, -0.05), (0.6, -0.05), (-0.55, 0.36), (0.55, 0.36)))
    return m


# ---------- chairs ----------
def office_chair_a():
    """High wool shell with soft waist, bent oak arms and an oak star base."""
    m = model("office_chair_a")
    wood_star(m, 0.4)
    m.box((0.2, 0.22, 0.03), (0, 0, 0.398), mat=WHITE, r=0.01, seg=2)
    side = spline([(-0.27, 0.405), (-0.25, 0.43), (-0.19, 0.437), (0, 0.433), (0.14, 0.44), (0.225, 0.49), (0.26, 0.6), (0.285, 0.78), (0.325, 0.97), (0.36, 1.08)], 3)
    P = shell(m, side, 0.54, 0.052, e=0.02, cr=0.15, bow=0.05, nu=6, width=lambda s: 0.54 - 0.05 * math.exp(-((s - 0.55) / 0.13) ** 2))
    for z in (0.5, 0.78):                                  # stitched seams
        m.tube([P(z, u / 4, 0.0265) for u in range(-4, 5)], 0.0035, n=5, mat=WOOL)
    for s in (-1, 1):
        m.tube(spline([(s * 0.09, -0.02, 0.4), (s * 0.24, -0.02, 0.395), (s * 0.325, -0.05, 0.47), (s * 0.33, -0.09, 0.6), (s * 0.325, -0.06, 0.655)], 3), 0.012, mat=OAK)
        with m.at((s * 0.325, 0.02, 0.662), (0, 0, s * 4)):
            m.prism(round_rect(0.056, 0.27, 0.027, 3), 0.022, (0, 0, 0), mat=OAK, r=0.007, seg=2, grain=1)
    m.tube([(0.08, 0.05, 0.395), (0.22, 0.05, 0.385)], 0.006, n=6, mat=WHITE)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Swivelling spindle-back captain's chair with a wool seat pad."""
    m = model("office_chair_b")
    wood_star(m, 0.4)
    m.cyl(0.11, 0.018, (0, 0, 0.402), n=16, mat=WHITE)
    m.prism(superellipse(0.54, 0.52, 3.2, 28), 0.032, (0, 0, 0.408), mat=OAK, r=0.012, seg=2)
    m.prism(superellipse(0.47, 0.45, 3.2, 28), 0.034, (0, -0.01, 0.427), mat=WOOL, r=0.014, seg=2)
    arm = spline([(-0.315, -0.17, 0.655), (-0.325, 0, 0.655), (-0.28, 0.18, 0.655), (-0.15, 0.28, 0.655), (0, 0.305, 0.655), (0.15, 0.28, 0.655), (0.28, 0.18, 0.655), (0.325, 0, 0.655), (0.315, -0.17, 0.655)], 3)
    with m.at((0, 0, 0.655), PLAN):
        shell(m, [(x, y) for x, y, _ in arm], 0.026, 0.045, OAK, e=0.01, nu=1)
    crest = spline([(-0.22, 0.285, 0.9), (-0.12, 0.335, 0.925), (0, 0.35, 0.93), (0.12, 0.335, 0.925), (0.22, 0.285, 0.9)], 3)
    with m.at((0, 0, 0.915), PLAN):
        shell(m, [(x, y) for x, y, _ in crest], 0.075, 0.02, OAK, e=0.008, cr=0.03, nu=1)
    for k in range(7):                                     # long spindles
        x = (k - 3) / 3
        leg(m, (x * 0.19, 0.35 - 0.05 * x * x, 0.9), (x * 0.155, 0.225 - 0.03 * x * x, 0.43), 0.0065, 0.009, n=6)
    for s in (-1, 1):                                      # short arm posts
        for x0, y0, x1, y1 in ((0.315, -0.13, 0.235, -0.1), (0.32, 0.03, 0.245, 0.04), (0.285, 0.165, 0.215, 0.14)):
            leg(m, (s * x0, y0, 0.65), (s * x1, y1, 0.43), 0.009, 0.0115, n=8)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """White spindle-back chair with a carved oak seat."""
    m = model("meeting_chair_a")
    m.prism(superellipse(0.47, 0.45, 3.0, 28), 0.034, (0, -0.02, SEAT - 0.034), mat=OAK, r=0.012, seg=2)
    legs(m, 0.15, 0.13, 0.43, 0.075, 0.09, 0.0175, 0.011, mat=WHITE, n=10)
    for s in (-1, 1):
        m.tube([(s * 0.193, -0.182, 0.18), (s * 0.193, 0.182, 0.18)], 0.009, n=6, mat=WHITE)
    m.tube([(-0.193, 0, 0.18), (0.193, 0, 0.18)], 0.009, n=6, mat=WHITE)
    crest = spline([(-0.235, 0.265), (-0.13, 0.3), (0, 0.312), (0.13, 0.3), (0.235, 0.265)], 3)
    with m.at((0, 0, 0.84), PLAN):
        shell(m, crest, 0.085, 0.02, WHITE, e=0.008, cr=0.035, nu=1)
    for k in range(7):
        x = (k - 3) / 3
        end = abs(k - 3) == 3
        leg(m, (x * 0.2, 0.311 - 0.035 * x * x, 0.82), (x * 0.17, 0.165 - 0.03 * x * x, 0.445), 0.0095 if end else 0.0065, 0.012 if end else 0.0085, mat=WHITE, n=8 if end else 6)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Round wool seat in an oak frame, one wide bent-wood back band."""
    m = model("meeting_chair_b")
    m.prism(superellipse(0.5, 0.48, 2.7, 28), 0.045, (0, -0.01, 0.38), mat=OAK, r=0.01, seg=2)
    m.prism(superellipse(0.47, 0.45, 2.4, 28), 0.05, (0, -0.01, SEAT - 0.05), mat=WOOL, r=0.022, seg=3)
    for s in (-1, 1):
        leg(m, (s * 0.19, -0.17, 0.42), (s * 0.23, -0.23, 0), 0.0185, 0.012)
        leg(m, (s * 0.2, 0.235, 0.42), (s * 0.225, 0.3, 0), 0.0185, 0.012)
        leg(m, (s * 0.2, 0.278, 0.72), (s * 0.2, 0.235, 0.41), 0.013, 0.0182)
        m.tube([(s * 0.21, -0.2, 0.2), (s * 0.212, 0.266, 0.23)], 0.008, n=6, mat=OAK)
    band = spline([(-0.29, 0.08), (-0.275, 0.18), (-0.2, 0.258), (-0.1, 0.292), (0, 0.302), (0.1, 0.292), (0.2, 0.258), (0.275, 0.18), (0.29, 0.08)], 3)
    with m.at((0, 0, 0.735), PLAN):
        shell(m, band, 0.14, 0.018, OAK, e=0.007, cr=0.045, nu=2, width=lambda s: 0.075 + 0.075 * math.sin(math.pi * s) ** 0.8)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Slim three-seat wool sofa on an oak frame, with a knitted throw."""
    m = model("sofa_a")
    m.box((2.1, 0.74, 0.04), (0, 0, 0.2), mat=OAK, r=0.01, seg=2)
    for y in (-0.31, 0.31):
        for x in (-0.94, 0, 0.94):
            leg(m, (x, y, 0.19), (x * 1.06, y * 1.14, 0), 0.026, 0.015)
    pad(m, (2.14, 0.8, 0.13), (0, 0.01, 0.28), r=0.04, crown=0, grid=(1, 1))
    for s in (-1, 1):
        pad(m, (0.12, 0.84, 0.4), (s * 1.09, 0, 0.42), (0, s * 5, 0), r=0.055, crown=0.003, grid=(1, 3), rs=3)
    pad(m, (2.12, 0.15, 0.58), (0, 0.35, 0.5), (-8, 0, 0), r=0.07, crown=0, grid=(4, 1), rs=3)
    for i in (-1, 0, 1):
        x = i * 0.685
        pad(m, (0.68, 0.64, 0.14), (x, -0.09, 0.39), r=0.045, crown=0.012, grid=(3, 3))
        piping(m, 0.672, 0.632, (x, -0.09, 0.424), corner=0.05, r=0.004, mat=WOOL)
        pad(m, (0.66, 0.36, 0.15), (x, 0.235, 0.62), (75, 0, 0), r=0.065, crown=0.02, grid=(4, 3))
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.15, SEAT))
    # throw over the right arm: path across X, widened along Y
    with m.at((1.09, -0.12, 0), (0, 0, 90)):
        over = [(0.078, 0.47), (0.07, 0.6), (0.045, 0.632), (0, 0.638), (-0.05, 0.632), (-0.083, 0.6), (-0.075, 0.45), (-0.068, 0.32)]
        shell(m, spline(over, 3), 0.34, 0.012, "fabric", e=0.004, nu=1)
        for k in range(12):                                # fringe
            y = -0.155 + 0.0282 * k
            m.rod((y, -0.068, 0.325), (y, -0.066, 0.285), 0.004, n=4, mat="fabric")
    return m


def spindle_side(m, x, y0, y1, top, n, seat=0.3):
    """Arm frame: two round posts, flat arm rest, spindles down to the seat rail."""
    leg(m, (x, y0, top), (x, y0 - 0.02, 0), 0.02, 0.014)
    leg(m, (x, y1, top), (x, y1 + 0.03, 0), 0.02, 0.014)
    m.tube([(x, y0, seat - 0.03), (x, y1, seat - 0.03)], 0.015, mat=OAK)
    m.prism(round_rect(0.065, y1 - y0 + 0.13, 0.03, 3), 0.022, (x, (y0 + y1) / 2 - 0.015, top - 0.004), mat=OAK, r=0.007, seg=2, grain=1)
    for k in range(1, n + 1):
        y = y0 + (y1 - y0) * k / (n + 1)
        m.tube([(x, y, seat - 0.03), (x, y, top)], 0.0075, n=6, cap=False, mat=OAK)


def sofa_b():
    """Open oak spindle sofa with loose wool seats and pale back cushions."""
    m = model("sofa_b")
    m.box((2.2, 0.72, 0.035), (0, 0, 0.29), mat=OAK, r=0.008)
    for s in (-1, 1):
        spindle_side(m, s * 1.12, -0.33, 0.33, 0.6, 7)
        m.tube([(-1.12, s * 0.33, 0.27), (1.12, s * 0.33, 0.27)], 0.015, mat=OAK)
        leg(m, (0, s * 0.31, 0.28), (0, s * 0.34, 0), 0.018, 0.013)
        leg(m, (s * 1.08, 0.41, 0.85), (s * 1.08, 0.33, 0.27), 0.013, 0.018)
    m.tube([(-1.13, 0.412, 0.85), (1.13, 0.412, 0.85)], 0.019, n=10, mat=OAK)
    for k in range(23):
        x = -0.99 + 0.09 * k
        m.tube([(x, 0.335, 0.3), (x, 0.41, 0.85)], 0.0075, n=6, cap=False, mat=OAK)
    for i in (-1, 0, 1):
        x = i * 0.72
        pad(m, (0.71, 0.68, 0.155), (x, -0.03, 0.3825), r=0.045, crown=0.012, grid=(3, 3))
        piping(m, 0.704, 0.674, (x, -0.03, 0.425), corner=0.05, r=0.004, mat=WOOL)
        pad(m, (0.69, 0.4, 0.15), (x, 0.262, 0.63), (80, 0, 0), r=0.06, crown=0.022, grid=(4, 3), mat="fabric", col="#e6e0d4")
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.15, SEAT))
    return m


def armchair_a():
    """High wing chair: a wool shell that wraps the sitter, oak arm caps and legs."""
    m = model("armchair_a")
    legs(m, 0.2, 0.18, 0.26, 0.09, 0.1, 0.022, 0.014)
    m.cyl(0.29, 0.03, (0, 0, 0.255), n=20, mat=OAK)
    # one curved wall on the floor plan: low in front, rising into the wings
    plan = spline([(-0.33, -0.36), (-0.365, -0.2), (-0.36, 0.0), (-0.31, 0.19), (-0.18, 0.3), (0, 0.335), (0.18, 0.3), (0.31, 0.19), (0.36, 0.0), (0.365, -0.2), (0.33, -0.36)], 3)

    def height(s):
        t = min(1, max(0, (0.5 - abs(s - 0.5) - 0.12) / 0.2))
        return 0.3 + 0.46 * t * t * (3 - 2 * t)
    with m.at((0, 0, 0.27), (-9, 0, 0)):
        with m.at(rot=PLAN):
            shell(m, plan, 0.76, 0.08, e=0.034, nu=4, width=height, shift=lambda s: height(s) / 2)
    m.prism(superellipse(0.68, 0.68, 4, 28), 0.09, (0, -0.03, 0.262), mat=WOOL, r=0.03, seg=2)
    m.prism(superellipse(0.62, 0.64, 4, 28), 0.13, (0, -0.07, SEAT - 0.13), mat=WOOL, r=0.045, seg=3)
    with m.at((0, 0.275, 0.7), (76, 0, 0)):
        pad(m, (0.46, 0.44, 0.1), r=0.045, crown=0.02, grid=(4, 4))
        for s in (-1, 1):
            m.ball(0.012, (s * 0.1, 0, 0.049), n=8, rings=4, mat=OAK)
    m.anchor("seat_anchor", (0, -0.12, SEAT))
    return m


def armchair_b():
    """Oak rocking chair: tall spindle back, slim runners, wool pads."""
    m = model("armchair_b")
    def floor(y):
        return 0.014 + 0.36 * (y - 0.02) ** 2
    for s in (-1, 1):
        x = s * 0.31
        runner = [(y, floor(y)) for y in (-0.42 + 0.09 * k for k in range(11))]
        with m.at((x, 0, 0)):
            shell(m, runner, 0.03, 0.028, OAK, e=0.009, nu=1)
        leg(m, (x, -0.24, 0.62), (x, -0.27, floor(-0.27)), 0.017, 0.015)
        leg(m, (s * 0.29, 0.22, 0.4), (x, 0.27, floor(0.27)), 0.018, 0.015)
        leg(m, (s * 0.25, 0.43, 1.06), (s * 0.29, 0.22, 0.38), 0.013, 0.018)
        m.tube([(x, -0.25, 0.36), (s * 0.295, 0.23, 0.35)], 0.014, mat=OAK)
        with m.at((s * 0.32, 0.01, 0.612), (0, 0, s * -4)):
            m.prism(round_rect(0.065, 0.62, 0.03, 3), 0.022, mat=OAK, r=0.007, seg=2, grain=1)
        for y in (-0.08, 0.08):
            m.tube([(x, y, 0.36), (s * 0.318, y, 0.62)], 0.0075, n=6, cap=False, mat=OAK)
    m.box((0.6, 0.5, 0.028), (0, -0.01, 0.367), mat=OAK, r=0.01, seg=2)
    m.tube([(-0.31, -0.255, 0.2), (0.31, -0.255, 0.2)], 0.01, mat=OAK)
    crest = spline([(-0.29, 0.42), (-0.14, 0.45), (0, 0.46), (0.14, 0.45), (0.29, 0.42)], 3)
    with m.at((0, 0, 1.06), PLAN):
        shell(m, crest, 0.1, 0.022, OAK, e=0.008, cr=0.045, nu=1)
    for k in range(7):
        x = (k - 3) / 3
        leg(m, (x * 0.19, 0.453 - 0.02 * x * x, 1.03), (x * 0.2, 0.215, 0.38), 0.0065, 0.0085, n=6)
    pad(m, (0.55, 0.52, 0.09), (0, -0.02, 0.415), r=0.035, crown=0.012, grid=(4, 4))
    pad(m, (0.46, 0.42, 0.075), (0, 0.27, 0.71), (72, 0, 0), r=0.034, crown=0.014, grid=(4, 4))
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


# ---------- tables ----------
def ring_of_chairs(m, n, r, rs, start=-90, z=TOP):
    """chair_1..n around a round table and one surface spot in front of each."""
    for k in range(n):
        d = start + 360 / n * k
        a = math.radians(d)
        yaw = (d - 90) % 360
        m.anchor(f"chair_{k + 1}", (r * math.cos(a), r * math.sin(a), 0), yaw=yaw - 360 if yaw > 180 else yaw)
        m.anchor(f"surface_{k + 1}", (rs * math.cos(a), rs * math.sin(a), z))
    m.anchor(f"surface_{n + 1}", (0, 0, z))


def long_table_anchors(m, w, d, xs=(-0.82, 0, 0.82), gap=0.23):
    """Three chairs on each long side, one at each end."""
    chairs = [(x, s * (d / 2 + gap)) for s in (-1, 1) for x in xs] + [(-w / 2 - gap, 0), (w / 2 + gap, 0)]
    for i, (x, y) in enumerate(chairs):
        t = (0, -y) if abs(y) > 0.1 else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(t[0], -t[1])))
    y = d / 2 - 0.22
    surfaces(m, [(x, -y, TOP) for x in xs] + [(x, y, TOP) for x in xs] + [(-w / 2 + 0.24, 0, TOP), (w / 2 - 0.24, 0, TOP), (-0.45, 0, TOP), (0.45, 0, TOP)])


def meeting_table_a():
    """Soft oval oak table on four stout white legs dipped in oak."""
    m = model("meeting_table_a")
    w, d = 2.7, 1.2
    slab(m, superellipse(w, d, 3.0, 64), TOP, 0.034, OAK, r=0.012)
    legs(m, 0.88, 0.34, 0.72, 0.13, 0.08, 0.042, 0.022, mat=WHITE, n=16, tip=(0.22, OAK))
    for s in (-1, 1):
        m.box((1.72, 0.026, 0.07), (0, s * 0.33, 0.682), mat=WHITE, r=0.007)
        m.box((0.026, 0.64, 0.07), (s * 0.87, 0, 0.682), mat=WHITE, r=0.007)
    m.prism(round_rect(0.44, 0.1, 0.048, 4), 0.004, (0, 0, TOP - 0.0015), mat=WHITE, r=0.0015)     # cable flap
    m.prism(round_rect(0.36, 0.014, 0.006, 2), 0.002, (0, -0.02, TOP + 0.0018), mat=WHITE, col=DARK, r=0)
    long_table_anchors(m, w, d)
    return m


def meeting_table_b():
    """Round white table with an oak edge on six crossing oak poles."""
    m = model("meeting_table_b")
    lined_top(m, circle(0.8, 48), circle(0.772, 48))
    m.cyl(0.4, 0.022, (0, 0, 0.712), n=28, mat=OAK)
    for k in range(6):
        a, b = math.radians(60 * k), math.radians(60 * k + 118)
        leg(m, (0.33 * math.cos(a), 0.33 * math.sin(a), 0.705), (0.42 * math.cos(b), 0.42 * math.sin(b), 0), 0.023, 0.017)
    ring(m, 0.215, 0.018, 0.335, 0.36, WHITE, n=28)
    ring_of_chairs(m, 6, 1.03, 0.55)
    return m


def coffee_table_a():
    """Two overlapping round tables: a large white tray and a small oak top."""
    m = model("coffee_table_a")
    with m.at((-0.16, 0.04, 0)):
        slab(m, circle(0.42, 40), 0.36, 0.02, WHITE, r=0.004, seg=1)
        ring(m, 0.43, 0.013, 0.335, 0.385, OAK, n=40)
        for k in range(3):
            a = math.radians(80 + 120 * k)
            leg(m, (0.28 * math.cos(a), 0.28 * math.sin(a), 0.345), (0.38 * math.cos(a), 0.38 * math.sin(a), 0), 0.021, 0.013)
    with m.at((0.36, -0.1, 0)):
        slab(m, circle(0.29, 32), 0.46, 0.022, OAK, r=0.007)
        for k in range(3):
            a = math.radians(-40 + 120 * k)
            leg(m, (0.18 * math.cos(a), 0.18 * math.sin(a), 0.442), (0.255 * math.cos(a), 0.255 * math.sin(a), 0), 0.018, 0.011, mat=WHITE, tip=(0.25, OAK))
    surfaces(m, [(-0.36, -0.08, 0.36), (-0.12, 0.26, 0.36), (-0.34, 0.2, 0.36), (0.38, -0.1, 0.46), (0.26, -0.24, 0.46)])
    return m


def coffee_table_b():
    """Rounded oak top over a white rack of dowels."""
    m = model("coffee_table_b")
    w, d, z = 1.2, 0.64, 0.42
    slab(m, superellipse(w, d, 4.5, 44), z, 0.028, OAK, r=0.009)
    legs(m, 0.42, 0.2, z - 0.02, 0.07, 0.05, 0.023, 0.013)
    for s in (-1, 1):
        m.tube([(-0.47, s * 0.23, 0.19), (0.47, s * 0.23, 0.19)], 0.011, mat=WHITE)
        m.box((0.8, 0.02, 0.04), (0, s * 0.2, z - 0.045), mat=OAK, r=0.005)
    for k in range(13):
        x = -0.42 + 0.07 * k
        m.tube([(x, -0.25, 0.195), (x, 0.25, 0.195)], 0.0075, n=6, mat=WHITE)
    stack(m, -0.12, -0.09, 0.2025, 2, 0.27, 0.2)
    surfaces(m, [(-0.35, -0.13, z), (0.33, 0.12, z), (0.02, -0.17, z), (-0.2, 0.15, z), (0.42, -0.1, z), (0, 0.02, z)])
    return m


def side_table_a():
    """Three-legged tray table with a turned handle post."""
    m = model("side_table_a")
    z = 0.5
    slab(m, circle(0.235, 32), z, 0.018, WHITE, r=0.004, seg=1)
    ring(m, 0.247, 0.013, z - 0.02, z + 0.026, OAK, n=32)
    for k in range(3):
        a = math.radians(-90 + 120 * k)
        leg(m, (0.13 * math.cos(a), 0.13 * math.sin(a), z - 0.014), (0.21 * math.cos(a), 0.21 * math.sin(a), 0), 0.018, 0.011)
    m.lathe([(0, 0), (0.014, 0), (0.009, 0.02), (0.008, 0.2), (0.011, 0.215), (0.019, 0.232), (0.013, 0.25), (0, 0.255)], (0, 0, z), n=12, mat=OAK)
    surfaces(m, [(-0.12, -0.03, z), (0.11, -0.07, z), (0.02, 0.13, z)])
    return m


def side_table_b():
    """Rounded white cube with an open niche and one oak drawer."""
    m = model("side_table_b")
    w, d, z = 0.46, 0.4, 0.55
    with m.at((0, d / 2, 0), (90, 0, 0)):                  # tube of bent plywood, open to the front
        loop = [(x, y + 0.36) for x, y in round_rect(w, 0.36, 0.075, 4)]
        inner = [(x, y + 0.36) for x, y in round_rect(w - 0.032, 0.328, 0.06, 4)]
        n = len(loop)
        V = [(*p, h) for h in (0, d) for q in (loop, inner) for p in q]
        F = []
        for i in range(n):
            j = (i + 1) % n
            F += [(i, j, 2 * n + j, 2 * n + i), (n + j, n + i, 3 * n + i, 3 * n + j),
                  (2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i), (j, i, n + i, n + j)]
        m.add(V, F, WHITE)
        m.prism(inner, 0.012, (0, 0, 0.004), mat=WHITE, r=0)
    m.box((w - 0.03, d - 0.03, 0.014), (0, 0, 0.36), mat=WHITE, r=0)
    m.box((w - 0.06, 0.02, 0.125), (0, -d / 2 + 0.006, 0.435), mat=OAK, r=0.012, seg=2, grain=0)
    m.box((w - 0.06, d - 0.06, 0.11), (0, 0.01, 0.43), mat=WHITE, r=0)
    knob(m, (0, -d / 2 - 0.004, 0.435), 0.015, WHITE)
    legs(m, 0.15, 0.12, 0.185, 0.035, 0.035, 0.018, 0.012)
    m.box((0.27, 0.2, 0.024), (0.02, -0.03, 0.208), (0, 0, 5), mat=WHITE, col="#8fa3a8", r=0.002)      # magazines
    m.box((0.25, 0.19, 0.016), (0.0, -0.03, 0.228), (0, 0, -4), mat=WHITE, col="#d9b98f", r=0.002)
    surfaces(m, [(0, 0, z - 0.01), (-0.1, -0.08, z - 0.01), (0.1, 0.07, z - 0.01)])
    return m


# ---------- storage ----------
def bookshelf_a():
    """White case with oak boards on tapered legs, filled with books and ceramics."""
    m = model("bookshelf_a")
    W, D, z0, H, t = 1.2, 0.34, 0.17, 1.95, 0.026
    for s in (-1, 1):
        m.box((t, D, H - z0), (s * (W - t) / 2, 0, (H + z0) / 2), mat=WHITE, r=0.008, seg=2)
        for y in (-0.12, 0.12):
            leg(m, (s * 0.5, y, z0 + 0.01), (s * 0.56, y * 1.3, 0), 0.024, 0.014)
    iw = W - 2 * t
    m.box((iw + 0.01, 0.012, H - z0 - 0.02), (0, D / 2 - 0.012, (H + z0) / 2), mat=WHITE, col="#d5dbd8", r=0)
    m.box((W + 0.03, D + 0.02, 0.028), (0, 0, H + 0.008), mat=OAK, r=0.01, seg=2)
    levels = [z0 + 0.026, 0.62, 0.98, 1.32, 1.65]
    for z in levels:
        m.box((iw + 0.004, D - 0.024, 0.024), (0, -0.002, z - 0.012), mat=OAK, r=0.004, grain=0)
    y, dp, x0 = -0.14, 0.25, -iw / 2 + 0.006
    x1 = -x0
    m.box((0.02, D - 0.03, levels[1] - levels[0] - 0.02), (0.06, 0, (levels[0] + levels[1]) / 2 - 0.012), mat=OAK, r=0.003)
    row(m, x0, 0.045, y, levels[0], 0.36, dp)
    # two drawers, bottom right
    for k in range(2):
        z = levels[0] + 0.1 + 0.2 * k
        m.box((iw / 2 - 0.09, D - 0.05, 0.188), (0.32, -0.008, z), mat=WHITE, r=0.008)
        knob(m, (0.32, -D / 2 + 0.016, z), 0.016)
    row(m, x0, -0.2, y, levels[1], 0.3, dp, lean=False)
    vase(m, (-0.06, -0.01, levels[1]), 0.24, 0.075, "#e8e2d4")
    row(m, 0.08, x1, y, levels[1], 0.29, dp)
    top = stack(m, -0.4, y, levels[2], 4)
    vase(m, (-0.4, y + 0.08, top), 0.1, 0.045, "#7e95a0", n=12)
    row(m, -0.22, 0.27, y, levels[2], 0.27, dp)
    m.box((0.2, 0.014, 0.25), (0.42, 0.06, levels[2] + 0.126), (-10, 0, 0), mat=OAK, r=0.004)      # picture
    m.box((0.17, 0.004, 0.22), (0.42, 0.0525, levels[2] + 0.126), (-10, 0, 0), mat="paint", col="#f2ede3", r=0)
    m.box((0.08, 0.004, 0.08), (0.41, 0.0495, levels[2] + 0.142), (-10, 0, 0), mat="paint", col="#7f98a2", r=0)
    row(m, x0, 0.06, y, levels[3], 0.27, dp)
    for k, c in enumerate(("#efe9dd", "#a9b59c", "#efe9dd")):         # bowls
        m.lathe([(0, 0), (0.035, 0), (0.085, 0.045), (0.08, 0.045), (0, 0.015)], (0.2, -0.02, levels[3] + 0.018 * k), n=16, mat="paint", col=c)
    row(m, 0.33, x1, y, levels[3], 0.25, dp, lean=False)
    vase(m, (-0.43, -0.01, levels[4]), 0.2, 0.06, "#c98f72")
    row(m, -0.3, 0.14, y, levels[4], 0.25, dp)
    m.box((0.32, 0.24, 0.16), (0.37, 0, levels[4] + 0.08), mat="paint", col="#c9d0ce", r=0.012, seg=2)      # felt box
    m.box((0.07, 0.006, 0.03), (0.37, -0.121, levels[4] + 0.1), mat=OAK, r=0.002)
    surfaces(m, [(-0.4, 0, H + 0.022), (0, 0, H + 0.022), (0.4, 0, H + 0.022)])
    return m


def bookshelf_b():
    """A-frame ladder shelf: oak rails, white trays that get deeper to the floor."""
    m = model("bookshelf_b")
    H, top = 1.85, 1.62
    def front(z):
        return -0.21 + 0.17 * z / H
    for s in (-1, 1):
        x = s * 0.53
        leg(m, (s * 0.44, front(H), H), (s * 0.56, front(0), 0), 0.017, 0.022)
        leg(m, (s * 0.44, 0.13, H), (s * 0.56, 0.2, 0), 0.017, 0.022)
        m.tube([(s * 0.44, front(H), H - 0.03), (s * 0.44, 0.13, H - 0.03)], 0.011, mat=OAK)
    levels = [0.18, 0.55, 0.92, 1.28, top]
    for z in levels:
        x = 0.56 - 0.12 * z / H
        y0, y1 = front(z) - 0.03, 0.2 - 0.07 * z / H + 0.03
        yc, dp = (y0 + y1) / 2, y1 - y0
        m.box((2 * x + 0.09, dp, 0.022), (0, yc, z - 0.011), mat=WHITE, r=0.008, seg=2)
        m.box((2 * x + 0.05, 0.012, 0.05), (0, y1 - 0.012, z + 0.012), mat=WHITE, r=0.004)
        m.tube([(-x - 0.03, y0 + 0.032, z - 0.032), (x + 0.03, y0 + 0.032, z - 0.032)], 0.01, mat=OAK)
    row(m, -0.46, -0.06, front(levels[1]) + 0.02, levels[1], 0.27, 0.22)
    top_z = stack(m, 0.27, front(levels[3]) + 0.01, levels[3], 3, 0.22, 0.16)
    vase(m, (0.27, 0.03, top_z), 0.13, 0.05, "#a9b59c")
    m.box((0.36, 0.26, 0.2), (0.24, 0.0, levels[0] + 0.1), mat="paint", col="#cfa57c", r=0.02, seg=2)          # basket
    for k in range(4):
        m.box((0.366, 0.266, 0.02), (0.24, 0.0, levels[0] + 0.035 + 0.045 * k), mat="paint", col="#b98c62", r=0.006)
    free = [(-0.3, 0), (0.15, 1), (0.42, 1), (-0.38, 2), (0, 2), (0.38, 2), (-0.36, 3), (-0.05, 3), (-0.32, 4), (0, 4), (0.32, 4)]
    surfaces(m, [(x, (front(levels[i]) + 0.17) / 2, levels[i]) for x, i in free])
    return m


def cabinet_a():
    """Oak sideboard with rounded ends and white sliding doors with finger holes."""
    m = model("cabinet_a")
    W, D, z0, z1 = 1.7, 0.45, 0.2, 0.78
    zc, h = (z0 + z1) / 2, z1 - z0
    with m.at((0, D / 2, zc), (90, 0, 0)):                 # rounded case, front to back
        m.prism(round_rect(W, h, 0.09, 5), D, mat=OAK, r=0.008, seg=2, grain=0)
        m.prism(round_rect(W - 0.05, h - 0.05, 0.068, 5), 0.004, (0, 0, D - 0.002), mat=WHITE, col="#8d8578", r=0)
    f = -D / 2
    for i, x in enumerate((-0.548, 0, 0.548)):
        o = 0.012 if i == 1 else 0.004
        if i == 1:
            m.box((0.55, o, h - 0.066), (x, f - o / 2, zc), mat=WHITE, r=0.004)
        else:
            s = -1 if i == 0 else 1
            pts = fillet([(-0.265 * s, -0.257), (0.27 * s, -0.257), (0.27 * s, 0.257), (-0.265 * s, 0.257)], 0.055, 4, closed=True)
            with m.at((x, f, zc), (90, 0, 0)):
                m.prism(pts if s > 0 else pts[::-1], 0.007, mat=WHITE, r=0.003)
        hx, face = x + (0.2 if i < 2 else -0.2), f - (0.012 if i == 1 else 0.007)
        m.lathe([(0.026, 0), (0.026, 0.0035), (0.019, 0.0035), (0.018, 0.0005), (0, 0.0005)], (hx, face, zc), (90, 0, 0), n=16, mat=OAK)
    legs(m, 0.62, 0.14, z0 + 0.01, 0.1, 0.05, 0.027, 0.015)
    for s in (-1, 1):
        m.box((1.28, 0.03, 0.03), (0, s * 0.14, z0 - 0.012), mat=OAK, r=0.006)
    surfaces(m, [(-0.62, 0, z1), (-0.3, 0.05, z1), (0, -0.05, z1), (0.3, 0.05, z1), (0.62, 0, z1)])
    return m


def cabinet_b():
    """Tall chest of drawers: oak case, a patchwork of white, sage and blue-grey fronts."""
    m = model("cabinet_b")
    W, D, z0, z1 = 0.9, 0.45, 0.18, 1.2
    m.box((W, D, z1 - z0), (0, 0, (z0 + z1) / 2), mat=OAK, r=0.02, seg=2, grain=2)
    m.box((W - 0.05, 0.004, z1 - z0 - 0.05), (0, -D / 2, (z0 + z1) / 2), mat=WHITE, col="#8d7c62", r=0)
    f, z = -D / 2 - 0.008, z1 - 0.034
    rows = ((0.17, (0.5, 0.5), ("#ffffff", "#b9c7b4")), (0.2, (1,), ("#ffffff",)), (0.2, (0.36, 0.64), ("#93a9b2", "#ffffff")),
            (0.32, (0.64, 0.36), ("#ffffff", "#b9c7b4")))
    full = W - 0.068
    for h, parts, cols in rows:
        x = -full / 2
        for p, c in zip(parts, cols):
            w = p * full
            m.box((w - 0.01, 0.018, h), (x + w / 2, f, z - h / 2), mat=WHITE, col=c, r=0.007)
            for dx in ((-0.2, 0.2) if p == 1 else (0,)):
                knob(m, (x + w / 2 + dx, f - 0.008, z - h / 2 + (0.08 if h > 0.3 else 0)), 0.018)
            x += w
        z -= h + 0.0105
    legs(m, 0.34, 0.14, z0 + 0.01, 0.06, 0.05, 0.026, 0.015)
    surfaces(m, [(-0.28, 0, z1), (0, 0.04, z1), (0.28, -0.03, z1)])
    return m


# ---------- lamps ----------
def floor_lamp_a():
    """Balanced oak boom with a hanging fabric cone."""
    m = model("floor_lamp_a")
    m.lathe([(0, 0), (0.17, 0), (0.175, 0.006), (0.172, 0.022), (0.05, 0.03), (0.03, 0.05), (0, 0.05)], (0.25, 0, 0), n=28, mat=WHITE)
    leg(m, (0.25, 0, 1.4), (0.25, 0, 0.03), 0.012, 0.018)
    m.tube([(0.44, 0, 1.18), (0.25, 0, 1.36), (-0.27, 0, 1.68)], [0.015, 0.014, 0.0095], mat=OAK)
    m.cyl(0.022, 0.045, (0.25, 0, 1.36), AXIS["y"], n=14, mat=WHITE)
    m.lathe([(0, -0.05), (0.03, -0.045), (0.034, 0), (0.03, 0.045), (0, 0.05)], (0.45, 0, 1.165), (0, -46, 0), n=14, mat=WHITE)       # counterweight
    m.tube([(-0.265, 0, 1.675), (-0.265, 0, 1.43)], 0.0035, n=6, mat=WHITE, col="#6d6a64")
    m.lathe([(0, 0.27), (0.022, 0.27), (0.03, 0.255), (0.03, 0.225), (0, 0.225)], (-0.265, 0, 1.18), n=14, mat=OAK)
    m.lathe([(0.19, 0), (0.194, 0), (0.05, 0.235), (0.026, 0.243), (0.026, 0.239), (0.047, 0.23), (0.19, 0)], (-0.265, 0, 1.18), n=28, mat="shade")
    m.lathe([(0.0, 0.045), (0.166, 0.045), (0.0, 0.052)], (-0.265, 0, 1.18), n=28, mat="shade", jitter=0)          # diffuser
    m.tube([(0.25, -0.02, 0.05), (0.25, -0.022, 0.09)], 0.005, n=6, mat=WHITE)
    m.anchor("light_anchor", (-0.265, 0, 1.24))
    return m


def paper_lantern(m, z0, z1, R, ribs, n=22):
    """Ribbed paper body, narrower at both ends."""
    prof = [(0, z0 + 0.004)]
    for k in range(2 * ribs + 1):
        t = k / (2 * ribs)
        r = R * (0.42 + 0.58 * math.sin(math.pi * t) ** 0.55)
        prof.append((r - (0.008 if k % 2 == 0 else 0), z0 + (z1 - z0) * t))
    prof.append((0, z1 - 0.004))
    m.lathe(prof, n=n, mat="shade", jitter=0)


def floor_lamp_b():
    """Tall ribbed paper lantern on three short oak legs."""
    m = model("floor_lamp_b")
    paper_lantern(m, 0.3, 1.3, 0.21, 11)
    for k in range(3):
        a = math.radians(-90 + 120 * k)
        c, s = math.cos(a), math.sin(a)
        leg(m, (0.06 * c, 0.06 * s, 0.315), (0.2 * c, 0.2 * s, 0), 0.016, 0.011)
    m.cyl(0.095, 0.02, (0, 0, 0.302), n=20, mat=OAK)
    m.cyl(0.092, 0.016, (0, 0, 1.302), n=20, mat=OAK)
    knob_z = [(0, 0), (0.012, 0), (0.009, 0.02), (0.016, 0.032), (0.01, 0.046), (0, 0.048)]
    m.lathe(knob_z, (0, 0, 1.31), n=12, mat=OAK)
    m.anchor("light_anchor", (0, 0, 0.8))
    return m


def desk_lamp_a():
    """White dome on a turned oak stem."""
    m = model("desk_lamp_a", ("desk",))
    m.lathe([(0, 0), (0.082, 0), (0.086, 0.006), (0.08, 0.02), (0.03, 0.034), (0.018, 0.06), (0.024, 0.13), (0.015, 0.2), (0.013, 0.27), (0, 0.27)], n=20, mat=OAK)
    dome = [(0.138, 0.232), (0.15, 0.232), (0.15, 0.245), (0.135, 0.285), (0.1, 0.32), (0.05, 0.342), (0.014, 0.348), (0, 0.349)]
    m.lathe(dome, n=28, mat=WHITE)
    m.lathe([(0, 0.24), (0.139, 0.24), (0.139, 0.233)], n=28, mat="bulb", jitter=0)
    m.lathe([(0, 0), (0.01, 0), (0.007, 0.01), (0.012, 0.018), (0, 0.026)], (0, 0, 0.346), n=10, mat=OAK)
    m.anchor("light_anchor", (0, 0, 0.21))
    return m


def desk_lamp_b():
    """Oak swing-arm lamp with a small white cone."""
    m = model("desk_lamp_b", ("desk",))
    m.lathe([(0, 0), (0.078, 0), (0.082, 0.006), (0.08, 0.022), (0.07, 0.028), (0, 0.028)], (0, 0.06, 0), n=22, mat=WHITE)
    a, b, c = (0, 0.06, 0.05), (0, 0.15, 0.27), (0, -0.07, 0.4)
    m.cyl(0.012, 0.04, (0, 0.06, 0.04), n=10, mat=WHITE)
    for s in (-1, 1):
        bar(m, (s * 0.012, *a[1:]), (s * 0.012, *b[1:]), 0.009, 0.018, mat=OAK, r=0.003)
        bar(m, (s * 0.012, *b[1:]), (s * 0.012, *c[1:]), 0.009, 0.018, mat=OAK, r=0.003)
    for p in (a, b, c):
        m.cyl(0.012, 0.044, p, AXIS["x"], n=12, bev=0.003, mat=WHITE)
    with m.at(c, (-22, 0, 0)):
        m.lathe([(0.072, -0.11), (0.078, -0.11), (0.028, 0.0), (0.018, 0.012), (0, 0.014)], n=22, mat=WHITE)
        m.lathe([(0, -0.098), (0.073, -0.098), (0.073, -0.108)], n=22, mat="bulb", jitter=0)
        m.anchor("light_anchor", (0, 0, -0.12))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/scandinavian/scandinavian.glb": models}
