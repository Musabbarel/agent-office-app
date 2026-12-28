"""Furniture style "mid century": warm teak, satin brass, mustard upholstery.

13 pieces, two designs (a, b) each. Splayed peg legs with brass ferrules, kidney
and boat shapes, tambour fronts, tufted cushions, cone and globe lamps. Blender
space, metres, front = -Y, origin at the floor centre (desk lamps: centre of the
underside). Slots: primary (teak), secondary (brass), accent (upholstery).
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, PLAN, SEAT, TOP, bar, buttons, circle, desk_anchors, fillet, pad,
                                       piping, ring, round_rect, shell, slab, spline, surfaces)
from furniture_scandinavian import castors, leg, long_table_anchors, ring_of_chairs, row, stack, superellipse, vase
from kit import Model, Vector, mat

STYLE = "mid_century"
MATS = {
    "primary": mat("#cb8d4c", "wood", 1.0),
    "secondary": mat("#c99a4e", "metal", 1.0, rough=0.75, metal=0.85),
    "accent": mat("#eba530", "fabric", 0.25),
    "shade": mat("#fff6e6", None, rough=0.35, emit="#ffdfae", emit_strength=1.0),
}
TEAK, BRASS, WOOL = "primary", "secondary", "accent"
SHADOW = "#6b5748"                        # tint of recesses
BOOKS = ("#c8892f", "#2f6f6d", "#8c3f28", "#e6dcc3", "#4d5a3c", "#d86f3a", "#20383f", "#b9a37a", "#efe6d2", "#6f2d25", "#7f9a8a")
MUSTARD, TEAL, IVORY = "#d9a233", "#2d6f70", "#efe5cd"


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- parts ----------
def loop(pts, n=5):
    """Smooth closed curve through all points."""
    P = [Vector(p) for p in pts]
    out = []
    for i in range(len(P)):
        a, b, c, d = (P[(i + k) % len(P)] for k in (-1, 0, 1, 2))
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)))
    return out


def soft_corners(pts, corners, r, n=3):
    """Closed outline with only the points numbered in `corners` rounded."""
    out = []
    for i, p in enumerate(pts):
        out += fillet([pts[i - 1], p, pts[(i + 1) % len(pts)]], r, n)[1:-1] if i in corners else [tuple(p)]
    return out


def scaled(pts, k):
    """Outline grown by k metres (good enough for a proud edge strip)."""
    w, d = max(p[0] for p in pts), max(p[1] for p in pts)
    return [(x * (1 + k / w), y * (1 + k / d)) for x, y in pts]


def peg(m, top, foot, r0=0.026, r1=0.013, ferrule=0.16, n=10):
    """Splayed peg leg with a brass ferrule."""
    leg(m, top, foot, r0, r1, TEAK, n, tip=(ferrule, BRASS))


def pegs(m, x, y, z, sx, sy, **kw):
    for a in (-1, 1):
        for b in (-1, 1):
            peg(m, (a * x, b * y, z), (a * (x + sx), b * (y + sy), 0), **kw)


def tambour(m, path, z0, z1, slat=0.022, depth=0.007, mat=TEAK, closed=False):
    """Slatted roll front: one ribbed skin along a plan path; the right-hand side
    of the path is the outside."""
    P = [Vector(p) for p in path]
    if closed:
        P.append(P[0])
    L = [0.0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    n = max(2, round(L[-1] / slat))
    V, F, uv = [], [], []
    ou, ov = m.rng.random(), m.rng.random()

    def at(s):
        i = next((k for k in range(1, len(L) - 1) if L[k] >= s), len(L) - 1)
        d = (P[i] - P[i - 1]).normalized()
        return P[i - 1].lerp(P[i], (s - L[i - 1]) / (L[i] - L[i - 1])), Vector((d.y, -d.x))
    for i in range(n):
        for t, h in ((0, 0), (0.14, 1), (0.86, 1)):
            p, o = at(L[-1] * (i + t) / n)
            q = p + o * depth * h
            V += [(q.x, q.y, z0), (q.x, q.y, z1)]
    p, o = at(L[-1])
    V += [(p.x, p.y, z0), (p.x, p.y, z1)]
    for i in range(3 * n):
        a = 2 * i
        F.append((a, a + 2, a + 3, a + 1))
        u = i * slat / 3 + ou
        uv.append([(ov, u), (ov, u + slat / 3), (ov + z1 - z0, u + slat / 3), (ov + z1 - z0, u)])
    m.add(V, F, mat, None, uv)


def button_pull(m, loc, r=0.016):
    """Round brass pull on a front face."""
    m.lathe([(r * 0.5, -0.002), (r * 0.45, 0.01), (r, 0.013), (r * 0.9, 0.02), (0, 0.017)], loc, (90, 0, 0), n=12, mat=BRASS)


def wedge_pull(m, loc, w=0.12):
    """Sculpted teak lip with a brass strip, under the top edge of a drawer."""
    with m.at(loc):
        m.box((w, 0.022, 0.018), (0, -0.009, 0), (18, 0, 0), mat=BRASS, r=0.006)


def star_base(m, top, R=0.3, n=5, roll=True):
    """Slim brass star with rising spokes."""
    z = 0.075 if roll else 0.012
    for i in range(n):
        with m.at(rot=(0, 0, 90 + 360 / n * i)):
            m.tube([(0, -0.02, 0.14), (0, -R * 0.45, 0.115), (0, -R - 0.01, z)], [0.021, 0.018, 0.011], n=8, mat=BRASS)
            if not roll:
                m.cyl(0.018, 0.012, (0, -R, 0.006), n=10, mat=BRASS)
    if roll:
        castors(m, R, n, BRASS, "#7c7468")
    m.lathe([(0, 0.09), (0.03, 0.09), (0.034, 0.1), (0.034, 0.16), (0.02, 0.18), (0.02, 0.27), (0.027, 0.275), (0.027, top - 0.01), (0.07, top), (0, top)], n=14, mat=BRASS)


def tufts(xs, ys):
    return [(x, y) for x in xs for y in ys]


def tufted(m, size, loc, rot, points, r=0.05, crown=0.016, grid=(6, 4), depth=0.024):
    """Cushion with pulled-in buttons; each button snaps to a vertex of the grid."""
    inner = [2 * (size[k] / 2 - r) for k in (0, 1)]
    points = [tuple((round((p[k] / inner[k] + 0.5) * grid[k]) / grid[k] - 0.5) * inner[k] for k in (0, 1)) for p in points]
    with m.at(loc, rot):
        pad(m, size, r=r, crown=crown, grid=grid, dent=buttons(points, depth, 0.042))
        for x, y in points:
            m.ball(0.012, (x, y, size[2] / 2 - depth + 0.002), n=6, rings=3, mat=WOOL)


# ---------- desks ----------
def desk_a():
    """Kidney top that hugs the sitter, two floating drawers, peg legs."""
    m = model("desk_a")
    half = [(0.42, -0.415), (0.8, -0.445), (0.945, -0.32), (0.965, 0), (0.87, 0.31), (0.5, 0.44)]
    top = loop([(0, -0.375), *half, (0, 0.46), *((-x, y) for x, y in half[::-1])], 4)
    slab(m, top, TOP, 0.03, TEAK, r=0.011)
    for s in (-1, 1):
        x = s * 0.6
        m.box((0.42, 0.56, 0.13), (x, -0.06, 0.658), mat=TEAK, r=0.012, seg=2, grain=0)
        m.box((0.39, 0.004, 0.1), (x, -0.341, 0.658), mat=TEAK, col=SHADOW, r=0)
        m.box((0.384, 0.016, 0.094), (x, -0.347, 0.658), mat=TEAK, r=0.004, grain=0, jitter=0.08)
        button_pull(m, (x, -0.354, 0.658))
        for b in (-1, 1):
            peg(m, (s * 0.72, b * 0.25 - 0.02, 0.6), (s * 0.83, b * 0.36, 0), 0.027, 0.013)
        m.box((0.03, 0.56, 0.03), (s * 0.72, -0.02, 0.585), mat=TEAK, r=0.006)
    m.box((0.82, 0.024, 0.09), (0, 0.2, 0.675), mat=TEAK, r=0.006)
    desk_anchors(m, -0.38, spots=((-0.72, -0.24), (0.72, -0.24), (-0.72, 0.18), (0.72, 0.18), (-0.43, 0.02), (0.43, 0.02)))
    return m


def hairpin(m, loc, foot, r=0.0075, spread=0.075):
    """Brass hairpin leg: two rods from a plate to one rounded foot."""
    (x, y, z), (fx, fy) = loc, foot
    d = Vector((fx - x, fy - y, 0)).normalized() * spread
    s = Vector((-d.y, d.x, 0))
    f = Vector((fx, fy, r))
    m.tube(fillet([Vector(loc) - s, f - s * 0.18, f + s * 0.18, Vector(loc) + s], 0.012, 2), r, n=6, mat=BRASS)
    m.box((0.12, 0.12, 0.006), (x, y, z - 0.002), mat=BRASS, r=0.002)


def desk_b():
    """Floating top above a slim case with a tambour front, brass hairpin legs."""
    m = model("desk_b")
    slab(m, round_rect(1.9, 0.9, 0.035, 3), TOP, 0.026, TEAK, r=0.008)
    for x in (-0.8, 0, 0.8):
        for y in (-0.3, 0.3):
            m.cyl(0.013, 0.04, (x, y, 0.71), n=10, mat=BRASS)
    z0, z1, f = 0.545, 0.694, -0.36
    for s in (-1, 1):
        x = s * 0.6
        m.box((0.58, 0.72, z1 - z0), (x, 0, (z0 + z1) / 2), mat=TEAK, r=0.01, seg=2, grain=0)
        m.box((0.54, 0.004, 0.115), (x, f, (z0 + z1) / 2), mat=TEAK, col=SHADOW, r=0)
        if s < 0:
            tambour(m, [(x - 0.265, f - 0.002), (x + 0.265, f - 0.002)], z0 + 0.018, z1 - 0.018, 0.024)
            m.box((0.012, 0.014, 0.075), (x + 0.2, f - 0.013, (z0 + z1) / 2), mat=BRASS, r=0.004)
        else:
            for k in (-1, 1):
                m.box((0.262, 0.012, 0.108), (x + k * 0.134, f - 0.006, (z0 + z1) / 2), mat=TEAK, r=0.004, grain=0, jitter=0.09)
                button_pull(m, (x + k * 0.134, f - 0.011, (z0 + z1) / 2), 0.013)
        for b in (-1, 1):
            hairpin(m, (s * 0.76, b * 0.25, z0 - 0.001), (s * 0.87, b * 0.36))
    m.box((0.64, 0.68, 0.05), (0, 0.02, z1 - 0.025), mat=TEAK, r=0.006)
    desk_anchors(m, -0.45, spots=((-0.72, -0.2), (0.72, -0.2), (-0.72, 0.2), (0.72, 0.2), (-0.44, 0.03), (0.45, 0.03)))
    return m


def desk_lead_a():
    """Executive kidney desk on two tambour drums, brass band round the edge."""
    m = model("desk_lead_a")
    half = [(0.42, -0.42), (0.85, -0.53), (1.14, -0.42), (1.2, -0.08), (1.06, 0.28), (0.6, 0.5)]
    top = loop([(0, -0.375), *half, (0, 0.56), *((-x, y) for x, y in half[::-1])], 4)
    slab(m, top, TOP, 0.05, TEAK, r=0.013)
    slab(m, scaled(top, 0.003), TOP - 0.019, 0.012, BRASS, r=0.002, seg=1)
    for s in (-1, 1):
        with m.at((s * 0.8, -0.05, 0)):
            tambour(m, superellipse(0.52, 0.76, 2.8, 36), 0.05, 0.705, 0.036, 0.01, closed=True)
            m.prism(superellipse(0.47, 0.71, 2.8, 28), 0.05, mat=BRASS, r=0.003)
            m.prism(superellipse(0.545, 0.785, 2.8, 36), 0.018, (0, 0, 0.046), mat=TEAK, r=0.005)
    screen = [(-0.62 + 0.124 * k, 0.40 - 0.10 * (k / 5 - 1) ** 2) for k in range(11)]
    with m.at((0, 0, 0.51), PLAN):
        shell(m, screen, 0.4, 0.022, TEAK, e=0.006, nu=1)
    pad(m, (0.94, 0.4, 0.007), (0, -0.14, TOP + 0.0035), r=0.003, crown=0, grid=(1, 1), rs=1)
    piping(m, 0.935, 0.395, (0, -0.14, TOP + 0.004), corner=0.006, r=0.004, mat=BRASS)
    desk_anchors(m, -0.375, back=0.26, key_z=TOP + 0.007, spots=((-0.95, -0.28), (0.95, -0.28), (-0.92, 0.12), (0.92, 0.12), (-0.62, -0.05), (0.62, -0.05), (-0.5, 0.36), (0.5, 0.36)))
    return m


def desk_lead_b():
    """Long tapered-edge top on a drawer block and a brass X, upholstered privacy panel."""
    m = model("desk_lead_b")
    w, d = 2.3, 1.05
    # knife-edge top: the underside is smaller than the upper face
    m.prism(round_rect(w, d, 0.03, 3), 0.022, (0, 0, TOP - 0.022), mat=TEAK, r=0.006, seg=2, grain=0)
    a, b = round_rect(w - 0.03, d - 0.03, 0.03, 3), round_rect(w - 0.2, d - 0.2, 0.03, 3)
    n = len(a)
    V = [(*p, TOP - 0.021) for p in a] + [(*p, TOP - 0.052) for p in b]
    m.add(V, [(n + i, n + (i + 1) % n, (i + 1) % n, i) for i in range(n)] + [tuple(range(n, 2 * n))[::-1]], TEAK, grain=0)
    x, pw, f = -0.74, 0.5, -0.4
    m.box((pw, 0.8, 0.48), (x, 0, 0.46), mat=TEAK, r=0.008, grain=2)
    m.box((pw - 0.04, 0.004, 0.44), (x, f, 0.46), mat=TEAK, col=SHADOW, r=0)
    z = 0.68
    for h in (0.12, 0.13, 0.175):
        m.box((pw - 0.045, 0.016, h), (x, f - 0.007, z - h / 2), mat=TEAK, r=0.004, grain=0, jitter=0.09)
        wedge_pull(m, (x, f - 0.014, z - 0.024))
        z -= h + 0.006
    for s in (-1, 1):
        for t in (-1, 1):
            peg(m, (x + s * 0.19, t * 0.31, 0.23), (x + s * 0.22, t * 0.37, 0), 0.024, 0.014, 0.3)
    x = 0.82                                                # brass X on the right
    for t, o in ((-1, -0.009), (1, 0.009)):
        bar(m, (x + o, t * 0.36, 0.012), (x + o, -t * 0.34, 0.7), 0.018, 0.04, mat=BRASS)
        m.box((0.06, 0.09, 0.012), (x, t * 0.36, 0.006), mat=BRASS, r=0.004)
    m.cyl(0.03, 0.05, (x, 0.005, 0.362), AXIS["x"], n=16, mat=BRASS)
    m.tube([(x, 0, 0.362), (-0.5, 0, 0.362)], 0.011, mat=BRASS)
    m.box((1.24, 0.024, 0.34), (0.13, 0.37, 0.53), mat=TEAK, r=0.006, grain=0)
    pad(m, (1.18, 0.29, 0.036), (0.13, 0.392, 0.53), (90, 0, 0), r=0.014, crown=0.004, rs=1, grid=(4, 2))
    for px in (-0.44, 0.7):
        m.box((0.02, 0.02, 0.05), (px, 0.37, 0.7), mat=BRASS, r=0.003)
    pad(m, (0.96, 0.44, 0.007), (0.06, -0.26, TOP + 0.0035), r=0.003, crown=0, grid=(1, 1), rs=1)
    desk_anchors(m, -d / 2, back=0.2, key_z=TOP + 0.007, spots=((-0.9, -0.25), (0.9, -0.25), (-0.9, 0.22), (0.9, 0.22), (-0.62, 0.0), (0.68, 0.0), (-0.55, 0.36), (0.55, 0.36)))
    return m


# ---------- chairs ----------
def office_chair_a():
    """Teak bucket with tufted mustard pads, teak arm paddles, brass star."""
    m = model("office_chair_a")
    star_base(m, 0.36)
    side = spline([(-0.25, 0.375), (-0.2, 0.366), (0, 0.366), (0.13, 0.378), (0.215, 0.44), (0.262, 0.56), (0.3, 0.74), (0.345, 0.92), (0.37, 1.0)], 2)
    shell(m, side, 0.52, 0.016, TEAK, e=0.005, cr=0.12, bow=0.02, nu=4)
    tufted(m, (0.49, 0.43, 0.088), (0, -0.045, 0.416), (0, 0, 0), tufts((-0.11, 0.11), (-0.08, 0.08)), r=0.042, grid=(5, 5), depth=0.02)
    tufted(m, (0.47, 0.5, 0.09), (0, 0.232, 0.735), (78, 0, 0), tufts((-0.1, 0.1), (-0.1, 0.09)), r=0.038, grid=(5, 5), depth=0.02)
    for s in (-1, 1):
        m.tube(spline([(s * 0.1, 0.0, 0.362), (s * 0.26, 0.0, 0.365), (s * 0.322, -0.01, 0.45), (s * 0.328, -0.02, 0.645)], 3), 0.0105, mat=BRASS)
        m.prism(loop([(s * 0.3, -0.17), (s * 0.335, -0.2), (s * 0.365, -0.16), (s * 0.355, 0.0), (s * 0.345, 0.14), (s * 0.32, 0.16), (s * 0.302, 0.1), (s * 0.31, -0.03)][::s], 2), 0.022, (0, 0, 0.642), mat=TEAK, r=0.007, seg=2, grain=1)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def horn_band(m, z, low=0.045, high=0.19, R=0.33, t=0.022):
    """One bent band: thin horns as arm rests, a tall curved back."""
    pts = [(-0.315, -0.2), (-0.33, -0.08), (-0.325, 0.06), (-0.27, 0.2), (-0.15, 0.285), (0, 0.31), (0.15, 0.285), (0.27, 0.2), (0.325, 0.06), (0.33, -0.08), (0.315, -0.2)]

    def h(s):
        k = min(1, max(0, (0.5 - abs(s - 0.5) - 0.18) / 0.26))
        return low + (high - low) * k * k * (3 - 2 * k)
    with m.at((0, 0, z), PLAN):
        shell(m, spline([(x * R / 0.33, y * R / 0.33) for x, y in pts], 2), high, t, TEAK, e=0.008, cr=0.02, nu=2, width=h, shift=lambda s: h(s) / 2)


def office_chair_b():
    """Captain's swivel chair: bent teak horn back on brass rods, round seat."""
    m = model("office_chair_b")
    star_base(m, 0.37)
    m.prism(superellipse(0.54, 0.52, 2.5, 28), 0.03, (0, -0.01, 0.37), mat=TEAK, r=0.012, seg=2)
    tufted(m, (0.5, 0.48, 0.085), (0, -0.015, 0.4175), (0, 0, 0), [(0, 0)], r=0.04, grid=(5, 5), depth=0.018)
    horn_band(m, 0.625)
    for s in (-1, 1):
        for x0, y0, x1, y1 in ((0.327, -0.09, 0.24, -0.07), (0.285, 0.185, 0.2, 0.15), (0.075, 0.302, 0.06, 0.225)):
            m.tube([(s * x1, y1, 0.385), (s * x0, y0, 0.64)], 0.008, mat=BRASS)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """One-piece bent teak chair with a narrow waist and a loose seat pad."""
    m = model("meeting_chair_a")
    side = spline([(-0.24, 0.425), (-0.2, 0.438), (-0.1, 0.434), (0.06, 0.43), (0.15, 0.452), (0.2, 0.53), (0.235, 0.66), (0.275, 0.84)], 3)

    def w(s):
        return 0.47 - 0.24 * math.exp(-((s - 0.56) / 0.085) ** 2) - 0.03 * max(0, (s - 0.6) / 0.4)
    shell(m, side, 0.47, 0.014, TEAK, e=0.005, cr=0.13, bow=0.028, nu=6, width=w)
    m.prism(superellipse(0.36, 0.33, 2.3, 26), 0.026, (0, -0.06, SEAT - 0.026), mat=WOOL, r=0.011, seg=2)
    m.cyl(0.11, 0.02, (0, -0.02, 0.415), n=16, mat=BRASS)
    pegs(m, 0.085, 0.09, 0.415, 0.125, 0.12, r0=0.017, r1=0.01, n=10)
    m.anchor("seat_anchor", (0, -0.05, SEAT))
    return m


def meeting_chair_b():
    """Upholstered chair with an oval back held by swept teak posts."""
    m = model("meeting_chair_b")
    m.box((0.46, 0.44, 0.04), (0, 0, 0.375), mat=TEAK, r=0.012, seg=2)
    pad(m, (0.5, 0.49, 0.08), (0, -0.02, 0.42), r=0.036, crown=0.01, grid=(4, 4))
    piping(m, 0.492, 0.482, (0, -0.02, 0.41), corner=0.045, r=0.0045, mat=WOOL)
    for s in (-1, 1):
        peg(m, (s * 0.19, -0.18, 0.38), (s * 0.22, -0.23, 0), 0.02, 0.011, 0.14, 10)
        peg(m, (s * 0.19, 0.2, 0.38), (s * 0.21, 0.29, 0), 0.02, 0.011, 0.14, 10)
        m.tube(spline([(s * 0.19, 0.19, 0.37), (s * 0.19, 0.235, 0.5), (s * 0.175, 0.262, 0.66), (s * 0.14, 0.295, 0.8)], 3), [0.018, 0.0178, 0.0174, 0.017, 0.016, 0.015, 0.014, 0.013, 0.012, 0.011], n=8, mat=TEAK)
    with m.at((0, 0.25, 0.73), (80, 0, 0)):
        m.prism(superellipse(0.46, 0.27, 2.3, 28), 0.014, (0, 0, -0.033), mat=TEAK, r=0.005, grain=0)
        m.prism(superellipse(0.45, 0.26, 2.3, 28), 0.05, (0, 0, -0.022), mat=WOOL, r=0.022, seg=3)
        for s in (-1, 1):
            m.ball(0.01, (s * 0.08, 0, 0.028), n=8, rings=4, mat=BRASS)
    m.anchor("seat_anchor", (0, -0.04, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Long low bench sofa: teak platform, button-tufted back, round bolsters."""
    m = model("sofa_a")
    m.box((2.3, 0.78, 0.045), (0, 0, 0.275), mat=TEAK, r=0.01, seg=2)
    for x in (-0.95, 0, 0.95):
        for y in (-0.29, 0.29):
            peg(m, (x, y, 0.255), (x * 1.08, y * 1.2, 0), 0.025, 0.014, 0.25)
    for y in (-0.29, 0.29):
        m.box((2.0, 0.035, 0.03), (0, y, 0.242), mat=TEAK, r=0.006)
    for i in (-1, 0, 1):
        x = i * 0.655
        tufted(m, (0.65, 0.68, 0.165), (x, -0.045, 0.3795), (0, 0, 0), tufts((-0.19, 0.19), (-0.15, 0.15)), r=0.04, grid=(6, 4), depth=0.02)
        piping(m, 0.643, 0.673, (x, -0.045, 0.427), corner=0.045, r=0.0045, mat=WOOL)
        tufted(m, (0.65, 0.42, 0.13), (x, 0.31, 0.64), (80, 0, 0), tufts((-0.19, 0.19), (-0.08, 0.08)), r=0.045, grid=(6, 4), depth=0.022)
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.15, SEAT))
    # teak back rail on brass posts
    m.box((2.0, 0.024, 0.2), (0, 0.412, 0.665), (-10, 0, 0), mat=TEAK, r=0.008, seg=2)
    for x in (-0.8, 0, 0.8):
        m.box((0.03, 0.012, 0.52), (x, 0.4, 0.51), (-10, 0, 0), mat=BRASS, r=0.003)
    prof = [(0, -0.31), (0.05, -0.31), (0.085, -0.295), (0.093, -0.27), (0.093, 0.27), (0.085, 0.295), (0.05, 0.31), (0, 0.31)]
    for s in (-1, 1):
        with m.at((s * 1.062, -0.03, 0.555), (90, 0, 0)):
            m.lathe(prof, n=18, mat=WOOL)
            m.cyl(0.018, 0.012, (0, 0, 0.312), n=12, mat=BRASS)
            m.tube([(x, y, 0.27) for x, y in circle(0.0945, 18)], 0.0045, n=5, mat=WOOL, closed=True)
        pad(m, (0.17, 0.64, 0.17), (s * 1.062, -0.03, 0.381), r=0.035, crown=0, grid=(1, 1), rs=1)
    return m


def sofa_b():
    """Crescent sofa with a channelled wrap-around back on a teak plinth."""
    m = model("sofa_b")
    cy, r0, r1 = -2.62, 2.2, 2.98

    def arc(r, a, b, n):
        return [(r * math.sin(math.radians(a + (b - a) * k / n)), cy + r * math.cos(math.radians(a + (b - a) * k / n))) for k in range(n + 1)]

    def sector(ra, rb, a, b, n=6, corner=0.04):
        """Counter-clockwise outline between two radii and two angles."""
        return soft_corners(arc(ra, a, b, n) + arc(rb, b, a, n), (0, n, n + 1, 2 * n + 1) if corner else (), corner)
    m.prism(sector(r0 + 0.1, r1 - 0.12, -19.5, 19.5, 10, 0), 0.05, (0, 0, 0.12), mat=TEAK, r=0.008, seg=2, grain=0)
    for a in (-17, 0, 17):
        for r in (r0 + 0.17, r1 - 0.2):
            t = math.radians(a)
            x, y = r * math.sin(t), cy + r * math.cos(t)
            peg(m, (x, y, 0.13), (x * 1.03, y, 0), 0.026, 0.017, 0.4)
    m.prism(sector(r0 + 0.02, r1 - 0.06, -21.6, 21.6, 12, 0), 0.15, (0, 0, 0.168), mat=WOOL, r=0.03, seg=2)
    for i in (-1, 0, 1):
        a = 14.4 * i
        m.prism(sector(r0, r1 - 0.13, a - 7.15, a + 7.15, 4, 0.05), 0.15, (0, 0, SEAT - 0.15), mat=WOOL, r=0.035, seg=3)
        t = math.radians(15.4 * i)
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (2.42 * math.sin(t), cy + 2.42 * math.cos(t), SEAT), yaw=-15.4 * i)
    # back: along the outer arc and round both ends
    end = [(2.36, 22.2), (2.55, 22.4), (2.76, 22.2)]
    side = [(r * math.sin(math.radians(a)), cy + r * math.cos(math.radians(a))) for r, a in end]
    back = [(-x, y) for x, y in side] + arc(r1 - 0.06, -19.6, 19.6, 10) + side[::-1]
    path = spline(back, 2)

    def h(s):
        k = min(1, max(0, (0.5 - abs(s - 0.5) - 0.02) / 0.2))
        return 0.36 + 0.24 * k * k * (3 - 2 * k)
    with m.at((0, 0, 0.2), PLAN):
        shell(m, path, 0.6, 0.12, ribs=26, rib=0.02, per=4, e=0.045, nu=1, width=h, shift=lambda s: h(s) / 2)
    return m


def armchair_a():
    """Reclined teak shell lounge chair with tufted pads on a brass star."""
    m = model("armchair_a")
    star_base(m, 0.3, 0.32, 4, roll=False)
    m.box((0.24, 0.3, 0.02), (0, -0.02, 0.305), mat=BRASS, r=0.006)
    seat = spline([(-0.37, 0.385), (-0.33, 0.352), (-0.2, 0.33), (0.0, 0.318), (0.14, 0.33), (0.2, 0.375)], 3)
    shell(m, seat, 0.68, 0.018, TEAK, e=0.006, cr=0.1, bow=0.06, nu=4)
    back = spline([(0.15, 0.47), (0.2, 0.55), (0.29, 0.76), (0.37, 0.93), (0.395, 1.0)], 3)
    shell(m, back, 0.66, 0.018, TEAK, e=0.006, cr=0.13, bow=0.025, nu=4)
    tufted(m, (0.6, 0.56, 0.125), (0, -0.09, 0.4), (3, 0, 0), tufts((-0.14, 0.14), (-0.1, 0.11)), r=0.05, grid=(5, 5))
    tufted(m, (0.58, 0.34, 0.1), (0, 0.155, 0.645), (66, 0, 0), tufts((-0.16, 0.16), (0,)), r=0.045, grid=(6, 4))
    tufted(m, (0.54, 0.2, 0.095), (0, 0.272, 0.89), (66, 0, 0), [(0, 0)], r=0.045, grid=(6, 2), depth=0.014)
    for s in (-1, 1):
        m.tube(spline([(s * 0.3, 0.02, 0.36), (s * 0.37, 0.05, 0.42), (s * 0.375, 0.13, 0.55), (s * 0.31, 0.2, 0.64)], 3), 0.012, mat=BRASS)
        pad(m, (0.075, 0.33, 0.04), (s * 0.375, -0.02, 0.575), (4, 0, 0), r=0.018, crown=0.003, grid=(1, 3))
        m.box((0.06, 0.31, 0.014), (s * 0.375, -0.02, 0.552), (4, 0, 0), mat=TEAK, r=0.005)
        m.tube([(s * 0.375, 0.06, 0.55), (s * 0.35, 0.04, 0.4)], 0.01, mat=BRASS)
        m.box((0.03, 0.014, 0.2), (s * 0.1, 0.255, 0.55), (-20, 0, 0), mat=BRASS, r=0.004)
        m.tube([(s * 0.1, 0.225, 0.47), (s * 0.1, 0.14, 0.33), (s * 0.1, 0.0, 0.305)], 0.011, mat=BRASS)
    m.anchor("seat_anchor", (0, -0.14, SEAT))
    return m


def armchair_b():
    """Easy chair with boomerang arm paddles and two loose cushions."""
    m = model("armchair_b")
    for s in (-1, 1):
        x = s * 0.35
        peg(m, (x, -0.24, 0.57), (s * 0.375, -0.33, 0), 0.021, 0.013, 0.1)
        peg(m, (x, 0.2, 0.55), (s * 0.375, 0.42, 0), 0.021, 0.013, 0.1)
        arm = loop([(0.315, -0.34), (0.36, -0.385), (0.415, -0.34), (0.42, -0.16), (0.395, 0.04), (0.375, 0.24), (0.35, 0.3), (0.325, 0.24), (0.335, 0.04), (0.322, -0.16)], 3)
        with m.at((0, 0, 0.565), (-3, 0, 0), (s, 1, 1)):
            m.prism(arm, 0.026, mat=TEAK, r=0.009, seg=2, grain=1)
        bar(m, (x, -0.3, 0.33), (x, 0.3, 0.27), 0.024, 0.05, mat=TEAK, r=0.007)
        bar(m, (s * 0.3, 0.16, 0.27), (s * 0.27, 0.44, 0.92), 0.024, 0.036, mat=TEAK, r=0.007)
        for y, z in ((-0.258, 0.326), (0.29, 0.271)):
            m.cyl(0.012, 0.008, (s * 0.364, y, z), AXIS["x"], n=10, bev=0.003, mat=BRASS)
    for y, z in ((-0.27, 0.325), (0.17, 0.28)):
        m.box((0.7, 0.03, 0.05), (0, y, z), mat=TEAK, r=0.007)
    for k in range(4):                                       # curved back slats
        t = 0.3 + 0.2 * k
        y, z = 0.16 + 0.28 * t, 0.27 + 0.65 * t
        with m.at((0, y, z), PLAN):
            shell(m, [(-0.29, 0), (-0.15, 0.022), (0, 0.03), (0.15, 0.022), (0.29, 0)], 0.055, 0.013, TEAK, e=0.004, nu=1)
    pad(m, (0.62, 0.6, 0.13), (0, -0.07, 0.4), (5, 0, 0), r=0.045, crown=0.014, grid=(4, 4))
    piping(m, 0.612, 0.592, (0, -0.07, 0.43), (5, 0, 0), corner=0.05, r=0.0045, mat=WOOL)
    tufted(m, (0.58, 0.54, 0.12), (0, 0.24, 0.7), (67, 0, 0), tufts((-0.13, 0.13), (-0.1, 0.1)), r=0.05, grid=(5, 5), depth=0.022)
    m.anchor("seat_anchor", (0, -0.12, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Boat-shaped top on two V trestles with a brass stretcher."""
    m = model("meeting_table_a")
    w, d = 2.8, 1.2
    side = [(w / 2 - w * k / 14, d / 2 - 0.2 * (k / 7 - 1) ** 2) for k in range(15)]
    outline = soft_corners([(-x, -y) for x, y in side] + side, (0, 14, 15, 29), 0.05)
    slab(m, outline, TOP, 0.034, TEAK, r=0.012)
    slab(m, [(x * 0.95, y * 0.93) for x, y in outline], TOP - 0.032, 0.014, TEAK, r=0.004, seg=1, col=SHADOW)
    for s in (-1, 1):
        x = s * 0.78
        m.box((0.09, 0.78, 0.045), (x, 0, 0.685), mat=TEAK, r=0.014, seg=2)
        for t in (-1, 1):
            peg(m, (x, t * 0.3, 0.68), (x + s * 0.17, t * 0.43, 0), 0.034, 0.017, 0.12, 14)
            peg(m, (x, t * 0.12, 0.68), (x - s * 0.13, t * 0.4, 0), 0.028, 0.015, 0.12, 14)
    m.box((1.56, 0.05, 0.05), (0, 0, 0.68), mat=TEAK, r=0.01)
    for t in (-1, 1):
        m.tube([(-0.92, t * 0.4, 0.17), (0.92, t * 0.4, 0.17)], 0.009, mat=BRASS)
    m.box((0.012, 1.18, 0.004), (0, 0, TOP - 0.0012), mat=BRASS, r=0.001)      # inlaid joint
    long_table_anchors(m, w, d)
    return m


def meeting_table_b():
    """Round table on three carved teak blades."""
    m = model("meeting_table_b")
    slab(m, circle(0.8, 48), TOP, 0.032, TEAK, r=0.012)
    ring(m, 0.803, 0.01, TOP - 0.022, TOP - 0.012, BRASS, n=48)
    curve = spline([(0.44, 0.7), (0.3, 0.655), (0.17, 0.53), (0.13, 0.38), (0.19, 0.22), (0.34, 0.1), (0.47, 0.035)], 4)
    inner = spline([(0.36, 0.0), (0.2, 0.05), (0.08, 0.14), (0.0, 0.2)], 3)
    blade = [(0.0, 0.719), (0.44, 0.719), *curve, (0.47, 0.0), *inner]
    for k in range(3):
        with m.at(rot=(0, 0, 30 + 120 * k)):
            with m.at((0, 0.02, 0), (90, 0, 0)):
                m.prism(blade[::-1], 0.04, mat=TEAK, r=0.01, seg=2, grain=1)
    m.cyl(0.05, 0.36, (0, 0, 0.42), n=18, mat=BRASS)
    m.cyl(0.13, 0.012, (0, 0, 0.713), n=20, mat=BRASS)
    ring_of_chairs(m, 6, 1.03, 0.55)
    return m


def coffee_table_a():
    """Kidney-shaped table on three splayed pegs."""
    m = model("coffee_table_a")
    z = 0.4
    top = loop([(-0.62, -0.08), (-0.46, -0.3), (-0.18, -0.29), (0.1, -0.16), (0.38, -0.2), (0.6, -0.1), (0.62, 0.12), (0.42, 0.3), (0.05, 0.35), (-0.36, 0.3), (-0.58, 0.14)], 4)
    slab(m, top, z, 0.03, TEAK, r=0.012)
    slab(m, scaled(top, 0.002), z - 0.012, 0.006, BRASS, r=0.001, seg=1)
    for x, y, fx, fy in ((-0.38, -0.14, -0.47, -0.21), (0.42, 0.03, 0.54, 0.02), (-0.1, 0.2, -0.13, 0.31)):
        peg(m, (x, y, z - 0.02), (fx, fy, 0), 0.027, 0.013, 0.2)
        m.cyl(0.042, 0.012, (x, y, z - 0.034), n=14, mat=TEAK)
    surfaces(m, [(-0.4, -0.1, z), (0.4, 0.05, z), (0, 0.06, z), (-0.3, 0.17, z), (0.18, 0.22, z)])
    return m


def coffee_table_b():
    """Long surfboard table with a second deck on brass rods."""
    m = model("coffee_table_b")
    z = 0.4
    slab(m, superellipse(1.35, 0.6, 2.2, 40), z, 0.024, TEAK, r=0.009)
    slab(m, superellipse(0.96, 0.42, 2.2, 28), 0.18, 0.018, TEAK, r=0.007)
    for a in (-1, 1):
        for b in (-1, 1):
            m.tube([(a * 0.4, b * 0.135, z - 0.02), (a * 0.36, b * 0.125, 0.17), (a * 0.47, b * 0.21, 0.01)], 0.0095, mat=BRASS)
            m.cyl(0.014, 0.012, (a * 0.473, b * 0.212, 0.006), n=10, mat=BRASS)
            m.cyl(0.016, 0.026, (a * 0.36, b * 0.125, 0.171), n=10, mat=BRASS)
    stack(m, -0.06, -0.09, 0.18, 2, 0.26, 0.19, cols=BOOKS)
    surfaces(m, [(-0.4, -0.06, z), (0.4, 0.06, z), (0, -0.14, z), (0.05, 0.14, z), (-0.2, 0.08, z)])
    return m


def side_table_a():
    """Guitar-pick top over a small lower deck, three pegs."""
    m = model("side_table_a")
    z = 0.54

    def pick(r, k=0.16):
        return [((r + r * k * math.cos(3 * a)) * math.sin(a), -(r + r * k * math.cos(3 * a)) * math.cos(a)) for a in (2 * math.pi * i / 36 for i in range(36))]
    slab(m, pick(0.225), z, 0.024, TEAK, r=0.009)
    slab(m, pick(0.13), 0.25, 0.016, TEAK, r=0.006)
    for k in range(3):
        a = math.radians(-90 + 120 * k)
        c, s = math.cos(a), math.sin(a)
        peg(m, (0.14 * c, 0.14 * s, z - 0.015), (0.245 * c, 0.245 * s, 0), 0.02, 0.011, 0.16)
        m.tube([(0.1 * c, 0.1 * s, 0.243), (0.195 * c, 0.195 * s, 0.243)], 0.006, n=6, mat=BRASS)
    surfaces(m, [(0, 0, z), (0, -0.13, z), (0.1, 0.07, z), (-0.1, 0.07, z)])
    return m


def side_table_b():
    """Tambour drum with a brass rim on short brass legs."""
    m = model("side_table_b")
    z = 0.52
    tambour(m, circle(0.215, 40), 0.13, z - 0.02, 0.028, 0.008, closed=True)
    slab(m, circle(0.236, 36), z, 0.026, TEAK, r=0.006)
    ring(m, 0.24, 0.008, z - 0.02, z + 0.008, BRASS, n=36)
    m.cyl(0.228, 0.018, (0, 0, 0.132), n=32, mat=TEAK)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        leg(m, (0.15 * math.cos(a), 0.15 * math.sin(a), 0.125), (0.19 * math.cos(a), 0.19 * math.sin(a), 0), 0.012, 0.008, BRASS, 10)
    button_pull(m, (0, -0.22, 0.34), 0.017)
    surfaces(m, [(0, 0, z), (-0.1, -0.08, z), (0.11, 0.07, z)])
    return m


# ---------- storage ----------
def bookshelf_a():
    """Tall teak case with raked sides, colour-blocked back and a tambour base."""
    m = model("bookshelf_a")
    W, z0, H, t = 1.3, 0.16, 1.92, 0.026
    d0, d1, back = 0.42, 0.28, 0.17

    def front(z):
        return back - d0 + (d0 - d1) * (z - z0) / (H - z0)
    for s in (-1, 1):                                        # raked side panels
        with m.at((s * (W / 2) - (t if s > 0 else 0), 0, 0), (90, 0, 90)):
            m.prism([(front(z0), z0), (back, z0), (back, H), (front(H), H)], t, mat=TEAK, r=0.005, grain=1)
    iw = W - 2 * t
    m.box((iw, 0.01, H - z0 - 0.02), (0, back - 0.008, (H + z0) / 2), mat=TEAK, r=0, grain=2, jitter=0.02)
    levels = [z0 + 0.024, 0.62, 0.97, 1.3, 1.62]
    for z in [*levels, H]:
        m.box((iw + 0.004, back - front(z) - 0.012, 0.024), (0, (back + front(z)) / 2 + 0.002, z - 0.012), mat=TEAK, r=0.004, grain=0)
    f = front(levels[1]) + 0.012                             # roll front over the lowest bay
    m.box((iw, 0.01, 0.41), (0, f + 0.012, 0.392), mat=TEAK, col=SHADOW, r=0)
    for s in (-1, 1):
        tambour(m, [(s * 0.312 - 0.3, f), (s * 0.312 + 0.3, f)], 0.19, 0.592, 0.03, 0.009)
        m.cyl(0.006, 0.16, (s * 0.045, f - 0.02, 0.4), n=8, bev=0.002, mat=BRASS)
        for z in (0.34, 0.46):
            m.cyl(0.004, 0.024, (s * 0.045, f - 0.008, z), AXIS["y"], n=6, bev=0.001, mat=BRASS)
        for y in (-0.16, 0.09):
            peg(m, (s * 0.52, y, z0 + 0.01), (s * 0.58, y * 1.35, 0), 0.026, 0.014, 0.25)
    # coloured panels and uprights between the shelves
    for x, i in ((-0.18, 1), (0.22, 2), (-0.12, 3), (0.28, 4)):
        z, up = levels[i], [*levels, H][i + 1] - 0.024
        m.box((0.018, back - front(z) - 0.03, up - z), (x, (back + front(z)) / 2 + 0.006, (up + z) / 2), mat=TEAK, r=0.003, grain=2)
    for x0, x1, i, c in ((-0.171, iw / 2, 1, TEAL), (-iw / 2, 0.211, 2, MUSTARD), (-0.111, iw / 2, 3, IVORY), (-iw / 2, 0.271, 4, TEAL)):
        z, up = levels[i], [*levels, H][i + 1] - 0.024
        m.box((x1 - x0, 0.006, up - z), ((x0 + x1) / 2, back - 0.016, (up + z) / 2), mat="paint", col=c, r=0)
    a, b, dp = -iw / 2 + 0.006, iw / 2 - 0.006, 0.22

    def books(x0, x1, i, h, lean=True):
        row(m, x0, x1, front(levels[i]) + 0.022, levels[i], h, dp, BOOKS, lean)
    books(a, -0.19, 1, 0.3, False)
    vase(m, (0.0, 0.0, levels[1]), 0.25, 0.07, "#d86f3a")
    books(0.13, b, 1, 0.29)
    books(a, -0.08, 2, 0.28)
    top = stack(m, 0.07, front(levels[2]) + 0.03, levels[2], 3, cols=BOOKS)
    m.ball(0.045, (0.07, -0.02, top + 0.043), n=12, rings=8, mat="paint", col=IVORY)
    books(0.235, b, 2, 0.28, False)
    books(a, -0.135, 3, 0.27, False)
    clock(m, (0.06, 0.02, levels[3]))
    books(0.2, b, 3, 0.26)
    vase(m, (-0.47, 0.02, levels[4]), 0.12, 0.07, MUSTARD)
    vase(m, (-0.3, 0.05, levels[4]), 0.22, 0.045, IVORY)
    books(-0.2, 0.265, 4, 0.25)
    books(0.295, b, 4, 0.24, False)
    surfaces(m, [(-0.42, 0.02, H), (0, 0.02, H), (0.42, 0.02, H)])
    return m


def clock(m, loc):
    """Little starburst mantel clock."""
    with m.at(loc):
        m.box((0.09, 0.05, 0.03), (0, 0, 0.015), mat=TEAK, r=0.006)
        for k in range(12):
            a = math.pi / 6 * k
            r = 0.115 if k % 2 else 0.095
            m.rod((0.04 * math.cos(a), 0, 0.14 + 0.04 * math.sin(a)), (r * math.cos(a), 0, 0.14 + r * math.sin(a)), 0.004, n=4, mat=BRASS)
        m.cyl(0.055, 0.03, (0, 0, 0.14), AXIS["y"], n=16, mat=BRASS)
        m.cyl(0.046, 0.004, (0, -0.0155, 0.14), AXIS["y"], n=16, bev=0.001, mat="paint", col=IVORY)
        m.box((0.004, 0.003, 0.034), (0, -0.019, 0.154), mat="paint", col="#2a2622", r=0)
        m.box((0.024, 0.003, 0.004), (0.01, -0.019, 0.14), mat="paint", col="#2a2622", r=0)


def bookshelf_b():
    """Stepped room divider: teak decks, brass rods and two colour panels."""
    m = model("bookshelf_b")
    D, t = 0.34, 0.026
    decks = [(-0.75, 0.75, 0.17), (-0.75, 0.75, 0.55), (-0.75, 0.42, 0.93), (-0.36, 0.42, 1.31), (-0.36, 0.12, 1.66)]
    for a, b, z in decks:
        m.box((b - a, D, t), ((a + b) / 2, 0, z - t / 2), mat=TEAK, r=0.006, seg=2, grain=0, jitter=0.07)
    for x, i in ((-0.74, 0), (0.08, 0), (0.74, 0), (-0.35, 1), (0.41, 1), (-0.74, 1), (0.08, 2), (-0.35, 3), (0.11, 3), (0.41, 2), (-0.35, 2)):
        lo, hi = decks[i][2] - 0.004, decks[i + 1][2] - t + 0.004
        if i in (0,) or (x, i) in ((-0.35, 1), (0.08, 2), (0.41, 1)):
            m.box((0.02, D - 0.02, hi - lo), (x, 0, (lo + hi) / 2), mat=TEAK, r=0.004, grain=2)
        else:
            for y in (-D / 2 + 0.03, D / 2 - 0.03):
                m.cyl(0.0085, hi - lo, (x, y, (lo + hi) / 2), n=8, bev=0.001, mat=BRASS)
    for x0, x1, i, c in ((0.09, 0.73, 0, MUSTARD), (-0.34, 0.4, 1, TEAL), (0.09, 0.4, 2, IVORY)):
        lo, hi = decks[i][2], decks[i + 1][2] - t
        m.box((x1 - x0, 0.01, hi - lo), ((x0 + x1) / 2, D / 2 - 0.02, (lo + hi) / 2), mat="paint", col=c, r=0)
    tambour(m, [(-0.73, -D / 2 + 0.03), (0.07, -D / 2 + 0.03)], 0.168, 0.526, 0.03, 0.009)
    m.cyl(0.006, 0.14, (-0.06, -D / 2 + 0.008, 0.35), n=8, bev=0.002, mat=BRASS)
    for z in (0.3, 0.4):
        m.cyl(0.004, 0.024, (-0.06, -D / 2 + 0.018, z), AXIS["y"], n=6, bev=0.001, mat=BRASS)
    for s in (-1, 1):
        for y in (-0.1, 0.1):
            peg(m, (s * 0.6, y, 0.15), (s * 0.66, y * 1.5, 0), 0.026, 0.014, 0.25)
        m.box((1.3, 0.03, 0.02), (0, s * 0.1, 0.137), mat=TEAK, r=0.004)
    row(m, -0.33, 0.02, -0.14, 0.55, 0.3, 0.24, BOOKS)
    vase(m, (-0.12, 0, 1.31), 0.24, 0.06, "#d86f3a")
    free = [(0.28, 0), (0.55, 0), (-0.55, 1), (0.22, 1), (0.58, 1), (-0.55, 2), (-0.14, 2), (0.24, 2), (0.27, 3), (-0.24, 4), (0.0, 4)]
    surfaces(m, [(x, 0, decks[i][2]) for x, i in free])
    return m


def cabinet_a():
    """Low credenza: roll fronts left and right, drawers between, sledge of pegs."""
    m = model("cabinet_a")
    W, D, z0, z1, t = 1.9, 0.46, 0.24, 0.76, 0.026
    f, zc = -D / 2, (z0 + z1) / 2
    for z in (z0 + t / 2, z1 - t / 2):
        m.box((W, D, t), (0, 0, z), mat=TEAK, r=0.007, seg=2, grain=0)
    for s in (-1, 1):
        m.box((t, D - 0.004, z1 - z0 - 0.02), (s * (W - t) / 2, 0, zc), mat=TEAK, r=0.005, grain=2)
        m.box((0.02, D - 0.03, z1 - z0 - 2 * t), (s * 0.29, 0.005, zc), mat=TEAK, r=0.003, grain=2)
        tambour(m, [(s * 0.61 - 0.313, f + 0.026), (s * 0.61 + 0.313, f + 0.026)], z0 + t, z1 - t, 0.027, 0.009)
        m.box((0.014, 0.018, 0.17), (s * 0.35, f + 0.012, zc), mat=BRASS, r=0.005)
    m.box((W - 0.04, 0.012, z1 - z0 - 0.04), (0, D / 2 - 0.012, zc), mat=TEAK, r=0, grain=0)
    m.box((0.56, 0.01, z1 - z0 - 2 * t), (0, f + 0.036, zc), mat=TEAK, col=SHADOW, r=0)
    z = z1 - t - 0.005
    for h in (0.1, 0.105, 0.115, 0.125):
        m.box((0.55, 0.018, h), (0, f + 0.022, z - h / 2), mat=TEAK, r=0.005, grain=0, jitter=0.1)
        wedge_pull(m, (0, f + 0.014, z - 0.02), 0.1)
        z -= h + 0.0045
    pegs(m, 0.68, 0.13, z0 + 0.004, 0.11, 0.07, r0=0.027, r1=0.014, ferrule=0.2)
    for s in (-1, 1):
        m.box((1.42, 0.03, 0.03), (0, s * 0.135, z0 - 0.012), mat=TEAK, r=0.006)
    surfaces(m, [(-0.7, 0, z1), (-0.35, 0.05, z1), (0, -0.05, z1), (0.35, 0.05, z1), (0.7, 0, z1)])
    return m


def cabinet_b():
    """Cocktail cabinet on tall pegs, doors inlaid with a brass sunburst."""
    m = model("cabinet_b")
    W, D, z0, z1 = 0.96, 0.44, 0.36, 1.2
    zc, f = (z0 + z1) / 2 + 0.02, -D / 2
    with m.at((0, D / 2, (z0 + z1) / 2), (90, 0, 0)):
        m.prism(round_rect(W, z1 - z0, 0.05, 4), D, mat=TEAK, r=0.007, seg=2, grain=0)
    m.box((W - 0.05, 0.004, z1 - z0 - 0.05), (0, f, (z0 + z1) / 2), mat=TEAK, col=SHADOW, r=0)
    for s in (-1, 1):
        m.box((0.445, 0.018, 0.63), (s * 0.2255, f - 0.007, zc + 0.05), mat=TEAK, r=0.004, grain=2, jitter=0.03)
    m.box((W - 0.064, 0.018, 0.12), (0, f - 0.007, z0 + 0.092), mat=TEAK, r=0.004, grain=0)
    for x in (-0.22, 0.22):
        button_pull(m, (x, f - 0.015, z0 + 0.092), 0.014)
    c, face = zc + 0.05, f - 0.016
    for k in range(24):                                      # rays end on an oval
        a = 2 * math.pi * (k + 0.5) / 24
        r1 = 0.29 if k % 2 else 0.22
        p, q = (0.075, r1)
        with m.at((0, face, c), (0, -math.degrees(a), 0)):
            m.box((q - p, 0.004, 0.005), ((p + q) / 2, 0, 0), mat=BRASS, r=0)
    for s in (-1, 1):                                        # two half-disc pulls
        half = [(s * 0.003, -0.055)] + [(s * (0.003 + 0.055 * math.sin(math.pi * k / 8)), -0.055 * math.cos(math.pi * k / 8)) for k in range(1, 8)] + [(s * 0.003, 0.055)]
        with m.at((0, face + 0.002, c), (90, 0, 0)):
            m.prism(half if s > 0 else half[::-1], 0.012, mat=BRASS, r=0.003)
    pegs(m, 0.33, 0.13, z0 + 0.004, 0.09, 0.07, r0=0.028, r1=0.013, ferrule=0.14)
    for s in (-1, 1):
        m.box((0.7, 0.03, 0.03), (0, s * 0.135, z0 - 0.012), mat=TEAK, r=0.006)
        m.tube([(s * 0.38, -0.168, 0.16), (s * 0.38, 0.168, 0.16)], 0.007, mat=BRASS)
    surfaces(m, [(-0.3, 0, z1), (0, 0.04, z1), (0.3, -0.03, z1)])
    return m


# ---------- lamps ----------
def cone_shade(m, loc, rot, col, r=0.095, h=0.19, mat="paint"):
    """Spun cone with a brass collar and a glowing disc in the mouth."""
    with m.at(loc, rot):
        m.lathe([(r - 0.004, 0), (r, 0), (r * 0.98, 0.012), (0.03, h - 0.01), (0.018, h), (0, h)], n=22, mat=mat, col=col)
        m.lathe([(0, 0.016), (r - 0.005, 0.016), (r - 0.004, 0)], n=22, mat="bulb", jitter=0)
        m.cyl(0.014, 0.03, (0, 0, h + 0.01), n=10, mat=BRASS)


def floor_lamp_a():
    """Brass stem with three coloured cones on swept arms."""
    m = model("floor_lamp_a")
    m.lathe([(0, 0), (0.15, 0), (0.155, 0.006), (0.15, 0.018), (0.03, 0.032), (0.014, 0.07), (0, 0.07)], n=24, mat=BRASS)
    m.cyl(0.0105, 1.55, (0, 0, 0.84), n=10, mat=BRASS)
    m.ball(0.018, (0, 0, 1.625), n=10, rings=6, mat=BRASS)
    for z, a, c, reach, tilt in ((1.52, -65, MUSTARD, 0.27, 28), (1.3, 175, TEAL, 0.25, 34), (1.08, 45, IVORY, 0.23, 30)):
        with m.at((0, 0, z), (0, 0, a)):
            m.cyl(0.017, 0.035, n=12, mat=BRASS)
            m.tube(spline([(0.01, 0, 0), (reach * 0.45, 0, 0.045), (reach * 0.85, 0, 0.05), (reach, 0, 0.02)], 3), 0.006, n=6, mat=BRASS)
            t = math.radians(tilt)
            h = 0.2
            cone_shade(m, (reach + h * math.sin(t), 0, 0.02 - h * math.cos(t)), (0, -tilt, 0), c, 0.092, 0.18)
    m.anchor("light_anchor", (0.15, -0.24, 1.32))
    return m


def floor_lamp_b():
    """Two opal globes on a tapered teak mast with a brass foot."""
    m = model("floor_lamp_b")
    m.lathe([(0, 0), (0.16, 0), (0.165, 0.007), (0.16, 0.022), (0.05, 0.03), (0.034, 0.06), (0, 0.06)], n=24, mat=BRASS)
    m.lathe([(0.02, 0.05), (0.026, 0.3), (0.028, 0.6), (0.022, 1.0), (0.013, 1.33)], n=12, mat=TEAK)
    for z, r in ((0.3, 0.029), (1.0, 0.025)):
        m.cyl(r, 0.018, (0, 0, z), n=14, mat=BRASS)
    m.lathe([(0, 1.32), (0.02, 1.32), (0.022, 1.345), (0.065, 1.372), (0.068, 1.385), (0, 1.385)], n=18, mat=BRASS)
    m.ball(0.165, (0, 0, 1.52), n=20, rings=11, mat="shade", jitter=0)
    m.tube(spline([(0, 0, 0.985), (0.13, 0, 0.95), (0.235, 0, 0.97), (0.25, 0, 1.04)], 3), 0.008, mat=BRASS)
    m.lathe([(0, 0), (0.012, 0), (0.042, 0.02), (0.044, 0.03), (0, 0.03)], (0.25, 0, 1.03), n=14, mat=BRASS)
    m.ball(0.095, (0.25, 0, 1.14), n=20, rings=10, mat="shade", jitter=0)
    m.anchor("light_anchor", (0, 0, 1.52))
    return m


def desk_lamp_a():
    """Mustard cone on a swept brass arm with a ball counterweight."""
    m = model("desk_lamp_a", ("desk",))
    m.lathe([(0, 0), (0.08, 0), (0.084, 0.005), (0.08, 0.016), (0.02, 0.026), (0.011, 0.05), (0, 0.05)], (0.03, 0.05, 0), n=22, mat=BRASS)
    m.tube([(0.03, 0.05, 0.03), (0.03, 0.05, 0.27)], 0.007, mat=BRASS)
    m.ball(0.016, (0.03, 0.05, 0.27), n=10, rings=6, mat=BRASS)
    arm = spline([(0.17, 0.14, 0.215), (0.03, 0.05, 0.27), (-0.07, -0.015, 0.345), (-0.12, -0.045, 0.35)], 4)
    m.tube(arm, 0.0055, n=6, mat=BRASS)
    m.ball(0.022, (0.17, 0.14, 0.215), n=12, rings=8, mat=BRASS)
    with m.at((-0.12, -0.045, 0.35), (0, 0, 31)):
        cone_shade(m, (-0.07, 0, -0.15), (0, 25, 0), None, 0.078, 0.145, mat=WOOL)
    m.anchor("light_anchor", (-0.19, -0.085, 0.17))
    return m


def desk_lamp_b():
    """Opal globe in a brass cup on a turned teak hourglass."""
    m = model("desk_lamp_b", ("desk",))
    m.lathe([(0, 0), (0.066, 0), (0.07, 0.006), (0.068, 0.014), (0, 0.014)], n=22, mat=BRASS)
    m.lathe([(0.062, 0.012), (0.05, 0.035), (0.026, 0.075), (0.02, 0.105), (0.026, 0.135), (0.042, 0.165), (0, 0.166)], n=22, mat=TEAK)
    m.cyl(0.0225, 0.012, (0, 0, 0.105), n=16, mat=BRASS)
    m.lathe([(0, 0.163), (0.046, 0.163), (0.058, 0.18), (0.06, 0.19), (0, 0.19)], n=20, mat=BRASS)
    m.ball(0.1, (0, 0, 0.268), n=22, rings=12, mat="shade", jitter=0)
    m.anchor("light_anchor", (0, 0, 0.268))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/mid_century/mid_century.glb": models}
