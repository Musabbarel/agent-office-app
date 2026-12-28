"""Furniture style "Japanese minimal": pale hinoki with black-stained details,
slats and shoji grids, visible joinery, indigo linen, paper lanterns.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours the slots primary (hinoki), secondary (black-stained wood),
accent (linen). Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, PLAN, SEAT, TOP, bar, book, book_stack, circle, desk_anchors, fillet, pad,
                                       piping, round_rect, shell, slab, spline, surfaces, turned)
from kit import Model, mat

STYLE = "japanese_minimal"
MATS = {
    "primary": mat("#ecc592", "wood", 1.0),
    "secondary": mat("#2b2826", "wood", 1.0, rough=0.9),
    "accent": mat("#40547c", "fabric", 0.25),
    "shade": mat("#f7ecd6", "plaster", 1.0, emit="#ffd9a2", emit_strength=1.3),
}
HINOKI, BLACK, LINEN = "primary", "secondary", "accent"
WASHI, NATURAL = "#f3ead8", "#d9ccb4"
SIDE = turned((0, 1, 0), (0, 0, 1), (1, 0, 0))      # prism outline (y, z), extruded along +X
CALM = ("#40547c", "#d8cfbc", "#8a9486", "#2b2d33", "#b9a88a", "#6d7f8c", "#a4553f", "#c9c2b4", "#56604f")


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- anchors shared by all tables ----------
def long_table_anchors(m, w, d, xs, z=TOP, inset=0.17, ends=True):
    """Chairs along both long sides at xs, one at each end, and a surface at every place."""
    chairs = [(x, s * (d / 2 + 0.23)) for s in (-1, 1) for x in xs]
    chairs += [(s * (w / 2 + 0.23), 0) for s in (-1, 1)] if ends else []
    for i, (x, y) in enumerate(chairs):
        a, b = (0, -y) if i < 2 * len(xs) else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(a, -b)))
    spots = [(x, s * (d / 2 - inset), z) for s in (-1, 1) for x in xs]
    surfaces(m, spots + [(s * (w / 2 - 0.22), 0, z) for s in (-1, 1)] + [(-w * 0.18, 0, z), (w * 0.18, 0, z)])


def round_table_anchors(m, r, n=6, z=TOP):
    for k in range(n):
        a = math.radians(-90 + 360 / n * k)
        c, s = math.cos(a), math.sin(a)
        m.anchor(f"chair_{k + 1}", ((r + 0.23) * c, (r + 0.23) * s, 0), yaw=(360 / n * k) % 360 - 180)
        m.anchor(f"surface_{k + 1}", ((r - 0.25) * c, (r - 0.25) * s, z))
    m.anchor(f"surface_{n + 1}", (0, 0, z))


def sofa_anchors(m, xs, y=-0.16):
    for i, x in enumerate(xs):
        m.anchor(f"seat_anchor_{i + 1}" if i else "seat_anchor", (x, y, SEAT))


def books(m, x0, x1, y, z, hmax, depth, colors=CALM, lean=False):
    """Row of standing books in a chosen palette; the last one may lean."""
    R, x, end = m.rng, x0, x1 - (0.1 if lean else 0)
    while (w := R.uniform(0.022, 0.05)) + x < end:
        book(m, w - 0.001, depth * R.uniform(0.75, 0.95), hmax * R.uniform(0.68, 0.95), (x, y + R.uniform(0, 0.012), z), col=R.choice(colors))
        x += w
    if lean:
        h, a = hmax * 0.8, 11
        book(m, 0.028, depth * 0.85, h, (x + h * math.sin(math.radians(a)), y + 0.004, z), (0, -a, 0), col=R.choice(colors))


# ---------- joinery ----------
def lattice(m, w, h, nx, nz, loc, t=0.009, depth=0.012, mat=HINOKI, rot=(0, 0, 0)):
    """Kumiko grid of nx x nz fields, facing the front."""
    with m.at(loc, rot):
        for i in range(1, nx):
            m.box((t, depth, h), (w * (i / nx - 0.5), 0, 0), mat=mat, r=0)
        for i in range(1, nz):
            m.box((w, depth - 0.003, t), (0, 0, h * (i / nz - 0.5)), mat=mat, r=0)


def shoji(m, w, h, loc, nx=3, nz=4, stile=0.03, mat=HINOKI, grid=HINOKI):
    """Paper screen with frame and grid; loc is its centre."""
    x, y, z = loc
    m.box((w - stile, 0.006, h - stile), (x, y + 0.004, z), mat="paint", col=WASHI, r=0)
    for s in (-1, 1):
        m.box((stile, 0.024, h), (x + s * (w - stile) / 2, y, z), mat=mat, r=0.003)
        m.box((w - 2 * stile, 0.022, stile), (x, y, z + s * (h - stile) / 2), mat=mat, r=0.003)
    lattice(m, w - 2 * stile, h - 2 * stile, nx, nz, (x, y - 0.003, z), mat=grid)


def peg(m, loc, axis="z", s=0.02, h=0.012, mat=BLACK):
    """Square end of a through tenon, slightly proud."""
    m.box((s, s, h), loc, AXIS[axis], mat=mat, r=0.0015)


def slats(m, x0, x1, n, size, y, z, mat=HINOKI, r=0.003, **kw):
    """n upright slats of size (width, depth, height) between x0 and x1."""
    for i in range(n):
        m.box(size, (x0 + (x1 - x0) * (i + 0.5) / n, y, z), mat=mat, r=r, grain=2, **kw)


def slat_drum(m, r, n, size, z, mat=HINOKI, a0=0.0, a1=360.0, loc=(0, 0)):
    """Upright slats (tangential, radial, height) on a circle, seen from above."""
    full = a1 - a0 >= 360
    for k in range(n):
        a = a0 + (a1 - a0) * (k / n if full else k / (n - 1))
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        m.box(size, (loc[0] + r * c, loc[1] + r * s, z), (0, 0, a + 90), mat=mat, r=0.003, grain=2)


def pull(m, loc, r=0.017):
    """Round black drawer knob."""
    x, y, z = loc
    m.cyl(r, 0.016, (x, y - 0.007, z), AXIS["y"], n=12, mat=BLACK)


def front(m, w, h, loc, knob=True):
    """Plain hinoki drawer or door front; loc is the centre of its back face."""
    x, y, z = loc
    m.box((w, 0.02, h), (x, y - 0.01, z), mat=HINOKI, r=0.003, jitter=0.06, grain=0)
    if knob:
        pull(m, (x, y - 0.02, z))


def cushion(m, size, loc, rot=(0, 0, 0), tufts=(), **kw):
    """Flat linen cushion with a sewn edge and little tufts."""
    dent = lambda a, b: sum(0.014 * math.exp(-((a - p) ** 2 + (b - q) ** 2) / 0.0014) for p, q in tufts)
    kw = {"r": min(0.03, size[2] * 0.42), "crown": 0.008, "grid": (5, 5) if tufts else (3, 3), **kw}
    mt = kw.get("mat", LINEN)
    with m.at(loc, rot):
        pad(m, size, dent=dent if tufts else None, **kw)
        for p, q in tufts:
            m.ball(0.011, (p, q, size[2] / 2 - 0.013), n=6, rings=4, mat=mt, col=kw.get("col"))


def lantern(m, r, h, loc, ribs=9, n=22, mouth=0.34, power=0.5):
    """Ribbed paper lantern; loc is its centre."""
    prof = []
    for i in range(2 * ribs + 1):
        t = i / ribs - 1
        q = r * max(mouth, (1 - t * t * (1 - mouth**2)) ** power)
        prof.append((q * (1.0 if i % 2 else 0.955), t * h / 2))
    m.lathe([(0, prof[0][1] + 0.01), *prof, (0, prof[-1][1] - 0.01)], loc, n=n, mat="shade", jitter=0)
    x, y, z = loc
    for s in (-1, 1):
        q = r * mouth
        m.lathe([(q - 0.012, -0.008), (q + 0.004, -0.008), (q + 0.004, 0.008), (q - 0.012, 0.008), (q - 0.012, -0.008)], (x, y, z + s * h / 2), n=n, mat=BLACK)


# ---------- desks ----------
def desk_a():
    """Breadboard top on two slatted end frames, tied by a wedged beam."""
    m = model("desk_a")
    for i in range(3):
        m.box((1.64, 0.2985, 0.034), (0, 0.3 * (i - 1), TOP - 0.017), mat=HINOKI, r=0.002, jitter=0.07, grain=0)
    for s in (-1, 1):
        m.box((0.098, 0.9, 0.036), (s * 0.87, 0, TOP - 0.018), mat=HINOKI, r=0.004, grain=1)
        for y in (-0.3, 0, 0.3):
            peg(m, (s * 0.85, y, TOP - 0.0045))
        x = s * 0.76
        for y in (-0.375, 0.375):
            m.box((0.055, 0.055, 0.714), (x, y, 0.357), mat=HINOKI, r=0.005)
        m.box((0.04, 0.7, 0.05), (x, 0, 0.689), mat=HINOKI, r=0.004)
        m.box((0.04, 0.7, 0.045), (x, 0, 0.1), mat=HINOKI, r=0.004)
        for k in range(7):
            m.box((0.018, 0.03, 0.55), (x, (k - 3) * 0.092, 0.393), mat=BLACK, r=0.002)
        for y in (-0.375, 0.375):
            peg(m, (x + s * 0.0245, y, 0.1), "x")
        # wedge that locks the beam
        m.box((0.022, 0.026, 0.12), (s * 0.812, 0.23, 0.3), (0, 0, 0), mat=BLACK, r=0.003)
    m.box((1.72, 0.03, 0.075), (0, 0.23, 0.3), mat=HINOKI, r=0.004)
    m.box((1.47, 0.024, 0.05), (0, 0.36, 0.689), mat=HINOKI, r=0.003)
    for z in (0.49, 0.56, 0.63):
        m.box((1.47, 0.016, 0.04), (0, 0.375, z), mat=BLACK, r=0.002)
    m.box((0.4, 0.55, 0.1), (0.5, -0.08, 0.664), mat=BLACK, r=0.004)
    front(m, 0.4, 0.096, (0.5, -0.355, 0.664))
    desk_anchors(m, -0.45, spots=((-0.7, -0.22), (0.7, -0.22), (-0.7, 0.22), (0.7, 0.22), (-0.42, 0.02), (0.42, 0.02)))
    return m


def desk_b():
    """Waterfall slab on the left, black-cored drawer tower on the right, slatted back."""
    m = model("desk_b")
    m.box((1.9, 0.9, 0.042), (0, 0, TOP - 0.021), mat=HINOKI, r=0.004, grain=0)
    m.box((0.042, 0.9, 0.707), (-0.929, 0, 0.3535), mat=HINOKI, r=0.004, grain=2)
    for y in (-0.36, -0.12, 0.12, 0.36):          # keys across the corner joint
        m.box((0.012, 0.045, 0.022), (-0.9455, y, TOP - 0.021), mat=BLACK, r=0.0015)
        m.box((0.022, 0.045, 0.012), (-0.929, y, TOP - 0.0045), mat=BLACK, r=0.0015)
    x, w = 0.66, 0.46
    m.box((w - 0.05, 0.74, 0.06), (x, 0.01, 0.03), mat=BLACK, r=0.003)
    m.box((w - 0.02, 0.8, 0.648), (x, 0.01, 0.384), mat=BLACK, r=0.003)
    for s in (-1, 1):
        m.box((0.022, 0.84, 0.64), (x + s * (w / 2 - 0.001), 0.0, 0.38), mat=HINOKI, r=0.003, grain=1)
    z = 0.692
    for h in (0.12, 0.18, 0.3):
        front(m, w - 0.032, h, (x, -0.388, z - h / 2))
        z -= h + 0.014
    m.box((1.32, 0.012, 0.42), (-0.24, 0.35, 0.48), mat=BLACK, r=0)
    slats(m, -0.9, 0.42, 17, (0.045, 0.02, 0.44), 0.336, 0.48)
    desk_anchors(m, -0.45, spots=((-0.72, -0.2), (0.72, -0.2), (-0.72, 0.2), (0.72, 0.22), (-0.44, 0.05), (0.45, 0.05)))
    return m


def desk_lead_a():
    """Single live-edge slab with butterfly keys on two sawn trestles."""
    m = model("desk_lead_a")
    n = 14
    wave = lambda x, p: 0.016 * math.sin(3.1 * x + p) + 0.01 * math.sin(7.3 * x + 2 * p)
    xs = [-1.17 + 2.34 * k / n for k in range(n + 1)]
    outline = [(x, -0.52 + wave(x, 0.4)) for x in xs] + [(x, 0.53 + wave(x, 2.0)) for x in xs[::-1]]
    slab(m, outline, TOP, 0.056, r=0.014, grain=0)
    crack = spline([(1.13, 0.17, 0), (0.95, 0.21, 0), (0.7, 0.16, 0), (0.45, 0.2, 0), (0.28, 0.17, 0)], 3)
    with m.at((0, 0, TOP + 0.0002), scale=(1, 1, 0.3)):
        m.tube([p[:] for p in crack], [0.006 - 0.004 * k / (len(crack) - 1) for k in range(len(crack))], n=6, mat=BLACK)
    for x, y, a in ((0.97, 0.205, 95), (0.66, 0.165, 84), (0.4, 0.19, 92), (-0.86, -0.02, 4)):
        m.prism([(-0.062, -0.03), (0, -0.011), (0.062, -0.03), (0.062, 0.03), (0, 0.011), (-0.062, 0.03)], 0.012, (x, y, TOP - 0.0105), (0, 0, a), mat=BLACK, r=0.0012)
    leg = [(-0.42, 0), (-0.27, 0), (-0.2, 0.09), (0.2, 0.09), (0.27, 0), (0.42, 0), (0.3, 0.36), (0.38, 0.694), (-0.38, 0.694), (-0.3, 0.36)]
    for s in (-1, 1):
        m.prism(leg, 0.056, (s * 0.8 - 0.028, 0, 0), SIDE, mat=HINOKI, r=0.006, grain=1)
        m.box((0.026, 0.03, 0.19), (s * 0.87, 0.02, 0.4), mat=BLACK, r=0.004)
        for y in (-0.22, 0.22):
            peg(m, (s * 0.8305, y, 0.6), "x", 0.026)
    m.box((1.86, 0.045, 0.12), (0, 0.02, 0.4), mat=HINOKI, r=0.006)
    pad(m, (0.96, 0.44, 0.008), (0, -0.25, TOP + 0.004), r=0.003, crown=0, grid=(1, 1), rs=1)
    desk_anchors(m, -0.525, back=0.2, key_z=TOP + 0.008, spots=((-0.9, -0.25), (0.9, -0.25), (-0.9, 0.22), (0.9, 0.3), (-0.62, 0.0), (0.62, -0.02), (-0.55, 0.36), (0.55, 0.36)))
    return m


def desk_lead_b():
    """Two-layer top floating on black posts, hanging drawer boxes, linen screen."""
    m = model("desk_lead_b")
    m.box((2.4, 1.05, 0.03), (0, 0, TOP - 0.015), mat=HINOKI, r=0.004, grain=0)
    m.box((2.2, 0.86, 0.022), (0, 0, 0.709), mat=BLACK, r=0.002)
    m.box((2.34, 0.99, 0.024), (0, 0, 0.686), mat=HINOKI, r=0.004, grain=0)
    for s in (-1, 1):
        for y in (-0.42, 0.42):
            m.box((0.06, 0.06, 0.675), (s * 1.06, y, 0.3375), mat=BLACK, r=0.005)
        m.box((0.03, 0.8, 0.045), (s * 1.06, 0, 0.12), mat=BLACK, r=0.004)
        m.box((0.03, 0.8, 0.03), (s * 1.06, 0, 0.4), mat=BLACK, r=0.004)
        lattice(m, 0.78, 0.26, 6, 3, (s * 1.06, 0, 0.27), mat=HINOKI, rot=(0, 0, 90))
        x = s * 0.77
        m.box((0.5, 0.76, 0.28), (x, -0.02, 0.534), mat=HINOKI, r=0.005, grain=1)
        for z, h in ((0.612, 0.1), (0.476, 0.15)):
            front(m, 0.47, h, (x, -0.4, z), knob=False)
            m.box((0.12, 0.014, 0.018), (x, -0.4255, z + h / 2 - 0.02), mat=BLACK, r=0.003)
    m.box((2.06, 0.03, 0.045), (0, 0.42, 0.12), mat=BLACK, r=0.004)
    m.box((0.98, 0.012, 0.4), (0, 0.42, 0.45), mat=LINEN, r=0.003)
    for z in (0.26, 0.65):
        m.box((2.06, 0.028, 0.028), (0, 0.42, z), mat=BLACK, r=0.003)
    for x in (-0.5, -0.167, 0.167, 0.5):
        m.box((0.022, 0.03, 0.4), (x, 0.42, 0.455), mat=BLACK, r=0.003)
    desk_anchors(m, -0.525, back=0.22, spots=((-0.95, -0.24), (0.95, -0.24), (-0.95, 0.18), (0.95, 0.18), (-0.6, -0.05), (0.6, -0.05), (-0.55, 0.36), (0.55, 0.36)))
    return m


# ---------- chairs ----------
def wooden_star(m, top, arms=5, reach=0.285, mat=BLACK):
    """Swivel base with flat timber arms on small round castors."""
    for i in range(arms):
        with m.at(rot=(0, 0, 90 + 360 / arms * i)):
            m.prism([(-0.032, 0), (-0.02, -reach), (0.02, -reach), (0.032, 0)], 0.03, (0, 0, 0.062), mat=mat, r=0.006, grain=1)
            m.cyl(0.026, 0.034, (0, -reach + 0.018, 0.026), AXIS["x"], n=10, bev=0.009, mat=BLACK)
            m.cyl(0.008, 0.03, (0, -reach + 0.018, 0.053), n=6, mat=BLACK)
    m.cyl(0.055, 0.045, (0, 0, 0.1), n=16, bev=0.008, mat=mat)
    m.cyl(0.026, top - 0.12, (0, 0, top / 2 + 0.06), n=12, mat=BLACK)


def curved_rail(m, pts, h, t, z, mat=HINOKI, **kw):
    """Bent rail along (x, y) points, h high with its middle at z."""
    with m.at(rot=PLAN):
        return shell(m, pts, h, t, mat, e=t * 0.3, nu=1, shift=lambda s: z, **kw)


def arc_pts(w, y0, y1, n=8):
    """Shallow arc from (-w, y0) over (0, y1) to (w, y0)."""
    return [(w * (2 * k / n - 1), y1 + (y0 - y1) * (2 * k / n - 1) ** 2) for k in range(n + 1)]


def office_chair_a():
    """Slatted fan back, paddle arms and a tufted seat on a timber star."""
    m = model("office_chair_a")
    wooden_star(m, 0.385)
    m.box((0.2, 0.24, 0.02), (0, 0, 0.378), mat=BLACK, r=0.005)
    slab(m, round_rect(0.52, 0.5, 0.06, 3), 0.412, 0.026, HINOKI, r=0.006, seg=1)
    cushion(m, (0.49, 0.47, 0.052), (0, -0.005, 0.434), tufts=((-0.11, -0.1), (0.11, -0.1), (-0.11, 0.1), (0.11, 0.1)))
    curved_rail(m, arc_pts(0.24, 0.215, 0.255), 0.04, 0.026, 0.52)
    curved_rail(m, arc_pts(0.285, 0.265, 0.34), 0.095, 0.028, 0.93)
    for k in range(7):
        q = k / 3 - 1
        bar(m, (q * 0.2, 0.255 - 0.04 * (q * 0.83) ** 2, 0.53), (q * 0.235, 0.34 - 0.075 * (q * 0.82) ** 2, 0.90), 0.026, 0.013, BLACK if k % 2 else HINOKI, r=0.003)
    for s in (-1, 1):
        bar(m, (s * 0.15, 0.21, 0.395), (s * 0.15, 0.243, 0.53), 0.034, 0.024, HINOKI)
        m.box((0.09, 0.05, 0.022), (s * 0.29, 0.02, 0.399), mat=HINOKI, r=0.004)
        m.box((0.024, 0.05, 0.255), (s * 0.323, 0.02, 0.515), mat=HINOKI, r=0.004)
        slab_at = [(x + s * 0.323, y + 0.0) for x, y in round_rect(0.062, 0.3, 0.028, 3)]
        slab(m, slab_at, 0.66, 0.02, HINOKI, r=0.005, seg=1)
        peg(m, (s * 0.323, 0.02, 0.6585), s=0.016, h=0.007)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """One bent sheet of ash with a slot in the back, loose linen pads, four-arm base."""
    m = model("office_chair_b")
    wooden_star(m, 0.39, 4, 0.29)
    m.box((0.22, 0.22, 0.022), (0, 0, 0.393), mat=BLACK, r=0.005)
    side = spline([(-0.27, 0.39), (-0.245, 0.412), (-0.18, 0.418), (0.1, 0.413), (0.2, 0.43), (0.255, 0.5), (0.28, 0.62), (0.31, 0.78), (0.345, 0.9)], 3)
    P = shell(m, side, 0.52, 0.018, HINOKI, e=0.005, cr=0.09, bow=0.035, nu=6, across=True, width=lambda s: 0.52 - 0.1 * max(0, s - 0.45))
    cushion(m, (0.45, 0.42, 0.042), (0, -0.045, 0.439))
    a, b = P(0.66, 0, 0.022), P(0.93, 0, 0.022)
    tilt = math.degrees(math.atan2(b[2] - a[2], b[1] - a[1]))
    cushion(m, (0.36, 0.24, 0.036), [(p + q) / 2 for p, q in zip(a, b)], (tilt, 0, 0))
    for u in (-0.6, 0.6):       # ties that hold the back pad
        m.tube([P(0.86, u, 0.012), P(0.97, u, 0.012), P(1, u, 0.004), P(0.985, u, -0.013)], 0.006, n=5, mat=LINEN)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Black frame with a horseshoe crest rail that forms the arms."""
    m = model("meeting_chair_a")
    slab(m, round_rect(0.5, 0.47, 0.1, 4), 0.425, 0.03, HINOKI, r=0.008, seg=1)
    m.lathe([(0, 0), (0.18, 0), (0.205, 0.012), (0.205, 0.026), (0.18, 0.036), (0, 0.038)], (0, -0.01, 0.422), n=22, mat=LINEN)
    horse = fillet([(-0.275, -0.12), (-0.275, 0.25), (0.275, 0.25), (0.275, -0.12)], 0.25, 7)
    P = curved_rail(m, horse, 0.05, 0.03, 0.70, cr=0.02)
    for s in (-1, 1):
        m.tube([(s * 0.235, -0.225, 0.002), (s * 0.215, -0.195, 0.41)], [0.012, 0.018], mat=BLACK)
        m.tube([(s * 0.235, 0.255, 0.002), (s * 0.205, 0.19, 0.41), (s * 0.2, 0.212, 0.69)], [0.012, 0.018, 0.013], mat=BLACK)
        m.tube([(s * 0.215, -0.12, 0.405), (s * 0.272, -0.07, 0.69)], [0.012, 0.010], mat=BLACK)
        m.box((0.016, 0.42, 0.024), (s * 0.224, 0.015, 0.24), mat=BLACK, r=0.003)
    m.box((0.43, 0.024, 0.016), (0, 0.015, 0.24), mat=BLACK, r=0.003)
    for x in (-0.045, 0, 0.045):
        bar(m, (x, 0.2, 0.41), (x, 0.247, 0.69), 0.026, 0.01, HINOKI, r=0.002)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Square hinoki frame, high back with a kumiko panel, zabuton seat."""
    m = model("meeting_chair_b")
    x, w = 0.22, 0.44
    for s in (-1, 1):
        m.box((0.036, 0.036, 0.40), (s * x, -0.21, 0.20), mat=HINOKI, r=0.004)
        m.box((0.036, 0.036, 0.40), (s * x, 0.22, 0.20), mat=HINOKI, r=0.004)
        bar(m, (s * x, 0.22, 0.38), (s * x, 0.285, 0.93), 0.036, mat=HINOKI)
        m.box((0.024, 0.4, 0.024), (s * x, 0.0, 0.13), mat=HINOKI, r=0.003)
        peg(m, (s * (x + 0.0145), -0.21, 0.37), "x", 0.018)
    m.box((0.42, 0.024, 0.024), (0, 0.0, 0.13), mat=HINOKI, r=0.003)
    m.box((0.49, 0.48, 0.028), (0, 0.0, 0.401), mat=HINOKI, r=0.006)
    cushion(m, (0.46, 0.45, 0.052), (0, -0.01, 0.434), tufts=((0, 0),))
    with m.at((0, 0.22, 0.4), (-6.75, 0, 0)):
        for z, h in ((0.535, 0.045), (0.14, 0.035)):
            m.box((w - 0.03, 0.024, h), (0, 0, z), mat=HINOKI, r=0.003)
        for k in (-1, 0, 1):
            m.box((0.016, 0.014, 0.37), (k * 0.1, 0, 0.335), mat=BLACK, r=0.002)
        for z in (0.25, 0.335, 0.42):
            m.box((w - 0.03, 0.01, 0.014), (0, 0, z), mat=BLACK, r=0.002)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def pillow(m, size, loc, rot, col=None, mat="fabric"):
    m.cushion(size, loc, rot, mat=mat, col=col, n=6, soft=0.42)


def sofa_a():
    """Low platform with futon cushions; one end is left bare as a tray."""
    m = model("sofa_a")
    m.box((2.36, 0.88, 0.036), (0, 0, 0.232), mat=HINOKI, r=0.005, grain=0)
    for y in (-0.36, 0.36):
        m.box((2.26, 0.05, 0.07), (0, y, 0.18), mat=HINOKI, r=0.004)
    for x in (-0.84, 0, 0.84):
        m.box((0.07, 0.8, 0.145), (x, 0, 0.0725), mat=HINOKI, r=0.004)
        for y in (-0.36, 0.36):
            m.box((0.09, 0.07, 0.03), (x, y, 0.13), mat=HINOKI, r=0.003)
    # slatted low back
    m.box((2.0, 0.036, 0.045), (-0.17, 0.41, 0.70), mat=HINOKI, r=0.006)
    slats(m, -1.17, 0.83, 20, (0.03, 0.018, 0.44), 0.41, 0.465, r=0.002)
    seats = (-0.84, -0.18, 0.48)
    for x in seats:
        pad(m, (0.655, 0.70, 0.21), (x, -0.07, 0.355), r=0.045, crown=0.01, grid=(3, 3))
        piping(m, 0.647, 0.692, (x, -0.07, 0.355), corner=0.045, r=0.005, mat=LINEN)
        cushion(m, (0.64, 0.33, 0.13), (x, 0.31, 0.60), (76, 0, 0), r=0.05, crown=0.012)
    pillow(m, (0.4, 0.4, 0.13), (-0.98, 0.17, 0.62), (68, 0, 14), NATURAL)
    pillow(m, (0.46, 0.26, 0.11), (0.52, 0.185, 0.565), (68, 0, -8), "#efe6d6")
    # tray end: two inlaid boards
    for y in (-0.2, 0.2):
        m.box((0.3, 0.385, 0.012), (0.995, y, 0.25), mat=HINOKI, r=0.004, grain=1, jitter=0.1)
    sofa_anchors(m, seats, -0.19)
    m.anchor("surface_1", (0.995, -0.05, 0.256))
    return m


def sofa_b():
    """Black slatted box frame with wide hinoki arm boards."""
    m = model("sofa_b")
    for s in (-1, 1):
        x = s * 1.09
        for y in (-0.38, 0.38):
            m.box((0.05, 0.05, 0.58), (x, y, 0.29), mat=BLACK, r=0.005)
        for z in (0.2, 0.555):
            m.box((0.04, 0.72, 0.04), (x, 0, z), mat=BLACK, r=0.004)
        for k in range(8):
            m.box((0.016, 0.028, 0.32), (x, (k - 3.5) * 0.083, 0.38), mat=BLACK, r=0)
        m.box((0.13, 0.88, 0.028), (x, 0, 0.594), mat=HINOKI, r=0.007, seg=2, grain=1)
        for y in (-0.38, 0.38):
            peg(m, (x, y, 0.6045), s=0.026)
    for y in (-0.39, 0.38):
        m.box((2.14, 0.036, 0.07), (0, y, 0.235), mat=HINOKI, r=0.005)
    m.box((2.14, 0.74, 0.02), (0, 0, 0.262), mat=BLACK, r=0)
    m.box((0.05, 0.6, 0.23), (0, 0, 0.115), mat=BLACK, r=0.004)
    m.box((2.14, 0.034, 0.045), (0, 0.385, 0.74), mat=BLACK, r=0.005)
    slats(m, -1.05, 1.05, 24, (0.026, 0.014, 0.46), 0.385, 0.49, BLACK, r=0)
    for s in (-1, 1):
        m.box((0.045, 0.045, 0.2), (s * 1.05, 0.385, 0.66), mat=BLACK, r=0.004)
    seats = (-0.69, 0, 0.69)
    for x in seats:
        cushion(m, (0.68, 0.72, 0.19), (x, -0.045, 0.365), r=0.04, crown=0.012, tufts=((-0.16, 0.12), (0.16, 0.12), (-0.16, -0.14), (0.16, -0.14)))
        cushion(m, (0.67, 0.38, 0.14), (x, 0.27, 0.645), (78, 0, 0), r=0.045, crown=0.014)
    sofa_anchors(m, seats)
    return m


def armchair_a():
    """Two square hoops with grid infill carry a deep futon seat."""
    m = model("armchair_a")
    for s in (-1, 1):
        x = s * 0.365
        for y in (-0.36, 0.36):
            m.box((0.06, 0.045, 0.56), (x, y, 0.28), mat=HINOKI, r=0.004)
        m.box((0.075, 0.8, 0.032), (x, 0, 0.575), mat=HINOKI, r=0.006, seg=2, grain=1)
        m.box((0.06, 0.68, 0.036), (x, 0, 0.08), mat=HINOKI, r=0.004)
        lattice(m, 0.68, 0.46, 5, 4, (x, 0, 0.33), 0.012, 0.016, BLACK, (0, 0, 90))
    for y in (-0.33, 0.33):
        m.box((0.67, 0.04, 0.07), (0, y, 0.24), mat=HINOKI, r=0.004)
    m.box((0.67, 0.64, 0.016), (0, 0, 0.268), mat=BLACK, r=0)
    cushion(m, (0.655, 0.68, 0.185), (0, -0.03, 0.3675), r=0.04, crown=0.012, tufts=((0, 0),))
    with m.at((0, 0.33, 0.27), (-13, 0, 0)):
        m.box((0.66, 0.03, 0.05), (0, 0, 0.5), mat=HINOKI, r=0.005)
        slats(m, -0.31, 0.31, 6, (0.03, 0.016, 0.48), 0, 0.24, r=0.002)
        cushion(m, (0.64, 0.38, 0.13), (0, -0.085, 0.37), (90, 0, 0), r=0.045, crown=0.014)
    m.anchor("seat_anchor", (0, -0.09, SEAT))
    return m


def armchair_b():
    """Tub chair: a half circle of slats around a round cushion."""
    m = model("armchair_b")
    m.cyl(0.32, 0.05, (0, -0.01, 0.025), n=30, mat=BLACK)
    m.cyl(0.355, 0.2, (0, 0, 0.15), n=32, bev=0.012, mat=HINOKI)
    m.lathe([(0, 0), (0.29, 0), (0.33, 0.025), (0.345, 0.08), (0.345, 0.12), (0.325, 0.175), (0.26, 0.205), (0, 0.215)], (0, -0.02, 0.245), n=30, mat=LINEN)
    slat_drum(m, 0.363, 19, (0.036, 0.02, 0.6), 0.36, a0=-32, a1=212)
    arc = [(0.366 * math.cos(math.radians(a)), 0.366 * math.sin(math.radians(a))) for a in range(-38, 219, 16)]
    curved_rail(m, arc, 0.034, 0.05, 0.672, BLACK)
    inner = [(0.335 * math.cos(math.radians(a)), 0.335 * math.sin(math.radians(a))) for a in range(20, 161, 14)]
    with m.at(rot=PLAN):
        shell(m, inner, 0.2, 0.055, LINEN, e=0.024, cr=0.03, nu=1, shift=lambda s: 0.575)
    m.anchor("seat_anchor", (0, -0.08, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Long boards on two slatted black boxes, with a black tray groove in the middle."""
    m = model("meeting_table_a")
    w, d = 2.7, 1.15
    for s in (-1, 1):
        m.box((w, 0.5, 0.044), (0, s * 0.325, TOP - 0.022), mat=HINOKI, r=0.006, seg=2, grain=0, jitter=0.05)
        m.box((0.7, 0.148, 0.044), (s * 1.0, 0, TOP - 0.022), mat=HINOKI, r=0.004, grain=0)
    m.box((1.31, 0.15, 0.016), (0, 0, TOP - 0.03), mat=BLACK, r=0.002)
    m.box((2.3, 0.8, 0.02), (0, 0, 0.696), mat=BLACK, r=0.003)
    for s in (-1, 1):
        x = s * 0.72
        for z in (0.0225, 0.665):
            m.box((0.62, 0.62, 0.045), (x, 0, z), mat=BLACK, r=0.005)
        m.box((0.4, 0.4, 0.6), (x, 0, 0.35), mat=BLACK, r=0)
        for k in range(8):
            q = (k - 3.5) * 0.08
            for t in (-1, 1):
                m.box((0.03, 0.02, 0.6), (x + q, t * 0.285, 0.348), mat=BLACK, r=0)
                if 0 < k < 7:
                    m.box((0.02, 0.03, 0.6), (x + t * 0.285, q, 0.348), mat=BLACK, r=0)
    m.box((0.85, 0.05, 0.08), (0, 0, 0.62), mat=HINOKI, r=0.004)
    long_table_anchors(m, w, d, (-0.85, 0, 0.85))
    return m


def meeting_table_b():
    """Round top on a drum of hinoki slats around a black core."""
    m = model("meeting_table_b")
    slab(m, circle(0.8, 48), TOP, 0.03, r=0.007)
    m.lathe([(0, 0.695), (0.62, 0.695), (0.755, 0.7205), (0, 0.7205)], n=48, mat=HINOKI)
    m.cyl(0.33, 0.66, (0, 0, 0.37), n=28, mat=BLACK)
    m.cyl(0.43, 0.04, (0, 0, 0.02), n=36, bev=0.006, mat=BLACK)
    m.cyl(0.41, 0.022, (0, 0, 0.685), n=36, mat=BLACK)
    slat_drum(m, 0.372, 28, (0.036, 0.034, 0.64), 0.358)
    m.cyl(0.2, 0.012, (0, 0, TOP - 0.0045), n=36, bev=0.003, mat=BLACK)       # inlaid turning tray
    round_table_anchors(m, 0.8)
    return m


def coffee_table_a():
    """Low table with a raised black end lip and a slatted shelf underneath."""
    m = model("coffee_table_a")
    w, d, z = 1.25, 0.66, 0.36
    m.box((w, d, 0.034), (0, 0, z - 0.017), mat=HINOKI, r=0.005, seg=2, grain=0)
    for s in (-1, 1):
        m.box((0.034, d + 0.004, 0.05), (s * (w / 2 + 0.013), 0, z - 0.012), mat=BLACK, r=0.005, grain=1)
        for y in (-0.27, 0.27):
            m.box((0.055, 0.055, z - 0.034), (s * 0.55, y, (z - 0.034) / 2), mat=HINOKI, r=0.005)
            peg(m, (s * 0.55, y, z - 0.0045), s=0.03)
        m.box((0.03, 0.5, 0.035), (s * 0.55, 0, 0.115), mat=HINOKI, r=0.004)
    for y in (-0.27, 0.27):
        m.box((1.06, 0.022, 0.045), (0, y, z - 0.057), mat=HINOKI, r=0.003)
    for k in range(7):
        m.box((1.13, 0.034, 0.016), (0, (k - 3) * 0.067, 0.141), mat=BLACK, r=0.002)
    surfaces(m, [(-0.4, -0.12, z), (0, -0.14, z), (0.4, -0.1, z), (-0.35, 0.15, z), (0.05, 0.14, z), (0.4, 0.17, z)])
    return m


def coffee_table_b():
    """Two overlapping rounds: a pale one on slab legs and a lower black one."""
    m = model("coffee_table_b")
    with m.at((-0.16, 0.06, 0)):
        slab(m, circle(0.4, 40), 0.39, 0.034, r=0.008)
        for a in (0, 90):       # cross-lapped boards
            m.box((0.62, 0.032, 0.35), (0, 0, 0.178 - 0.0008 * (a > 0)), (0, 0, a + 20), mat=HINOKI, r=0.004, grain=0)
        for a in (20, 110, 200, 290):
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            peg(m, (0.25 * c, 0.25 * s, 0.3855), s=0.02)
    with m.at((0.36, -0.12, 0)):
        slab(m, circle(0.27, 32), 0.28, 0.026, BLACK, r=0.007)
        for k in range(3):
            a = math.radians(-60 + 120 * k)
            m.tube([(0.19 * math.cos(a), 0.19 * math.sin(a), 0), (0.17 * math.cos(a), 0.17 * math.sin(a), 0.256)], [0.014, 0.02], n=10, mat=BLACK)
    surfaces(m, [(-0.3, -0.06, 0.39), (-0.02, 0.18, 0.39), (-0.28, 0.24, 0.39), (0.42, -0.14, 0.28), (0.3, -0.24, 0.28)])
    return m


def side_table_a():
    """Small square table: tray top and crossed stretchers with through tenons."""
    m = model("side_table_a")
    z, h = 0.52, 0.19
    m.box((0.44, 0.44, 0.022), (0, 0, z - 0.011), mat=HINOKI, r=0.003)
    for s in (-1, 1):
        m.box((0.018, 0.45, 0.045), (s * 0.222, 0, z - 0.009), mat=BLACK, r=0.003)
        m.box((0.426, 0.018, 0.045), (0, s * 0.216, z - 0.009), mat=BLACK, r=0.003)
        for t in (-1, 1):
            bar(m, (s * (h + 0.012), t * (h + 0.012), 0), (s * (h - 0.01), t * (h - 0.01), z - 0.022), 0.032, mat=HINOKI)
        m.box((0.42, 0.016, 0.03), (0, s * h, 0.17), mat=HINOKI, r=0.003)
        m.box((0.016, 0.42, 0.03), (s * h, 0, 0.21), mat=HINOKI, r=0.003)
    for k in range(4):
        m.box((0.36, 0.05, 0.012), (0, (k - 1.5) * 0.085, 0.231), mat=HINOKI, r=0.002, jitter=0.08)
    surfaces(m, [(0, 0, z), (-0.1, -0.08, z), (0.1, 0.08, z)])
    return m


def side_table_b():
    """Black round lid on a drum of slats."""
    m = model("side_table_b")
    z = 0.48
    slab(m, circle(0.235, 32), z, 0.026, BLACK, r=0.007)
    m.cyl(0.2, 0.024, (0, 0, 0.03), n=28, mat=HINOKI)
    m.cyl(0.2, 0.02, (0, 0, z - 0.036), n=28, mat=HINOKI)
    slat_drum(m, 0.2, 18, (0.026, 0.016, z - 0.026), (z - 0.026) / 2)
    surfaces(m, [(0, 0, z), (-0.1, -0.08, z), (0.11, 0.06, z)])
    return m


# ---------- storage ----------
def vase(m, loc, h=0.2, col="#3a3f45", n=16, prof=((0.5, 0), (0.8, 0.25), (0.85, 0.5), (0.5, 0.8), (0.28, 0.9), (0.34, 1.0))):
    """Simple turned vessel; prof lists (radius, height) as fractions of h / 2 and h."""
    p = [(r * h * 0.4, z * h) for r, z in prof]
    m.lathe([(0, 0), *p, (p[-1][0] * 0.8, h), (0, h * 0.86)], loc, n=n, mat="paint", col=col)


def bowl(m, loc, r=0.08, col="#c9b9a0"):
    m.lathe([(0, 0), (r * 0.4, 0), (r * 0.45, 0.01), (r * 0.9, r * 0.45), (r, r * 0.72), (r * 0.94, r * 0.72), (r * 0.5, 0.02), (0, 0.016)], loc, n=16, mat="paint", col=col)


def bookshelf_a():
    """Staggered chigaidana shelves over two shoji doors, filled with books."""
    m = model("bookshelf_a")
    W, D, H = 1.3, 0.34, 1.86
    for sx in (-1, 1):
        for y in (-1, 1):
            m.box((0.036, 0.036, H), (sx * (W / 2 - 0.018), y * (D / 2 - 0.018), H / 2), mat=BLACK, r=0.004)
        for z in (0.09, 0.56, H - 0.03):
            m.box((0.026, D - 0.07, 0.03), (sx * (W / 2 - 0.018), 0, z), mat=BLACK, r=0.003)
    m.box((W + 0.06, D + 0.03, 0.03), (0, 0, H + 0.015), mat=HINOKI, r=0.005, seg=2)
    m.box((W - 0.05, 0.01, H - 0.08), (0, D / 2 - 0.02, H / 2 + 0.03), mat=HINOKI, r=0, grain=2)
    y0, iw = 0.0, W - 0.072
    m.box((iw, D - 0.03, 0.026), (0, 0, 0.087), mat=HINOKI, r=0.003)
    m.box((iw, D - 0.01, 0.026), (0, 0, 0.547), mat=HINOKI, r=0.003)
    m.box((iw, 0.01, 0.43), (0, 0.0, 0.317), mat=HINOKI, r=0)
    for s, y in ((-1, -0.135), (1, -0.108)):
        shoji(m, iw / 2 + 0.012, 0.432, (s * (iw / 4 - 0.004), y, 0.317), 4, 4, mat=BLACK, grid=BLACK)
    # uprights and staggered boards
    b, l, r = -0.25, -iw / 2, iw / 2
    boards = [(l, -0.06, 1.0), (-0.06, r, 0.90), (l, 0.2, 1.44), (0.2, r, 1.32)]
    for x0, x1, z in boards:
        m.box((x1 - x0, D - 0.035, 0.026), ((x0 + x1) / 2, y0, z - 0.013), mat=HINOKI, r=0.003, grain=0)
    for x, z0, z1 in ((-0.06, 0.56, 1.0), (0.2, 0.90, 1.44)):
        m.box((0.024, D - 0.04, z1 - z0 + 0.012), (x, y0, (z0 + z1) / 2 + 0.006), mat=BLACK, r=0.003)
    y, dp = -0.13, 0.23
    books(m, l + 0.004, -0.17, y, 0.56, 0.36, dp, lean=True)
    book_stack(m, 0.12, y, 0.56, 4, 0.24)
    books(m, 0.3, r - 0.004, y, 0.56, 0.28, dp)
    books(m, l + 0.004, -0.2, y, 1.0, 0.34, dp)
    bowl(m, (-0.11 + 0.02, -0.02, 1.0))
    vase(m, (0.07, -0.01, 0.90), 0.3, "#40547c")
    books(m, 0.215, 0.5, y, 0.90, 0.33, dp, lean=True)
    top = book_stack(m, -0.42, y, 1.44, 3, 0.26)
    bowl(m, (-0.42, -0.05, top), 0.06, "#5d6b5f")
    books(m, -0.26, 0.1, y, 1.44, 0.32, dp, lean=True)
    books(m, 0.21, 0.42, y, 1.32, 0.36, dp)
    vase(m, (0.52, -0.02, 1.32), 0.2, "#b0573c", prof=((0.5, 0), (1.0, 0.35), (0.95, 0.6), (0.4, 0.8), (0.2, 0.92), (0.3, 1.0)))
    surfaces(m, [(x, 0, H + 0.03) for x in (-0.45, 0, 0.45)])
    return m


def bookshelf_b():
    """Open ladder rack: black posts, thin boards, a half screen of slats."""
    m = model("bookshelf_b")
    X, H, D = 0.6, 1.9, 0.34
    levels = [0.16, 0.58, 1.0, 1.42, 1.84]
    for sx in (-1, 1):
        for y in (-0.13, 0.13):
            m.box((0.03, 0.03, H), (sx * X, y, H / 2), mat=BLACK, r=0.004)
        for z in levels:
            m.box((0.022, 0.24, 0.026), (sx * X, 0, z - 0.041), mat=BLACK, r=0.003)
    for z in levels:            # boards are notched around the posts
        q = [(0.584, -D / 2), (0.584, -0.11), (0.7, -0.11), (0.7, 0.11), (0.584, 0.11), (0.584, D / 2)]
        m.prism([*q, *((-x, -y) for x, y in q)], 0.028, (0, 0, z - 0.028), mat=HINOKI, r=0.004, grain=0)
    slats(m, 0.02, 0.56, 9, (0.022, 0.014, 1.27), 0.15, 0.79, HINOKI, r=0.002)
    m.box((0.6, 0.012, 0.03), (0.28, 0.163, 1.36), mat=BLACK, r=0.002)
    m.box((0.6, 0.012, 0.03), (0.28, 0.163, 0.24), mat=BLACK, r=0.002)
    books(m, -0.56, -0.2, -0.12, levels[1], 0.29, 0.22, lean=True)
    vase(m, (0.38, -0.02, levels[2]), 0.26, "#40547c")
    top = book_stack(m, -0.36, -0.1, levels[3], 3)
    bowl(m, (-0.36, -0.02, top), 0.065, "#c9b9a0")
    m.box((0.36, 0.25, 0.17), (-0.34, 0, levels[0] + 0.085), mat=HINOKI, r=0.005)
    m.box((0.37, 0.26, 0.024), (-0.34, 0, levels[0] + 0.18), mat=BLACK, r=0.004)
    free = [(0.1, 0), (0.42, 0), (0.1, 1), (0.42, 1), (-0.42, 2), (0, 2), (0.0, 3), (0.42, 3), (-0.42, 4), (0, 4), (0.42, 4)]
    surfaces(m, [(x, 0, levels[i]) for x, i in free])
    return m


def cabinet_a():
    """Low sideboard with sliding shoji doors on a black sled."""
    m = model("cabinet_a")
    W, D, z0, z1 = 1.7, 0.46, 0.14, 0.72
    zc, h = (z0 + z1) / 2, z1 - z0
    m.box((W, D, 0.032), (0, 0, z1 - 0.016), mat=HINOKI, r=0.005, seg=2, grain=0)
    m.box((W, D, 0.03), (0, 0, z0 + 0.015), mat=HINOKI, r=0.005, grain=0)
    for s in (-1, 1):
        m.box((0.03, D - 0.004, h - 0.05), (s * (W / 2 - 0.016), 0, zc), mat=HINOKI, r=0.004, grain=2)
        for z in (z0 + 0.09, zc, z1 - 0.09):
            peg(m, (s * (W / 2 - 0.004), -0.15, z), "x", 0.016)
            peg(m, (s * (W / 2 - 0.004), 0.15, z), "x", 0.016)
    m.box((W - 0.05, 0.012, h - 0.05), (0, D / 2 - 0.02, zc), mat=HINOKI, r=0, grain=0)
    m.box((W - 0.05, 0.012, h - 0.05), (0, -0.1, zc), mat=BLACK, r=0)
    ih = h - 0.066
    for x, y in ((-0.565, -0.19), (0.565, -0.19)):
        shoji(m, 0.55, ih, (x, y, zc - 0.001), 4, 5, stile=0.028, grid=HINOKI)
    dh = (ih - 0.02) / 3
    for i in range(3):          # black drawers in the middle
        z = z0 + 0.034 + dh / 2 + i * (dh + 0.01)
        m.box((0.56, 0.05, dh), (0, -0.19, z), mat=BLACK, r=0.004)
        m.box((0.12, 0.016, 0.014), (0, -0.219, z + dh / 2 - 0.02), mat=HINOKI, r=0.003)
    for s in (-1, 1):
        m.box((0.05, D - 0.08, 0.05), (s * 0.62, 0, 0.025), mat=BLACK, r=0.004)
        for y in (-0.15, 0.15):
            m.box((0.05, 0.05, 0.1), (s * 0.62, y, 0.09), mat=BLACK, r=0.004)
    surfaces(m, [(x, 0, z1) for x in (-0.65, -0.32, 0, 0.32, 0.65)])
    return m


def cabinet_b():
    """Step chest: three towers of drawers that climb like a stair."""
    m = model("cabinet_b")
    D, w = 0.46, 0.42
    f = -D / 2 + 0.03
    for i, (H, cells) in enumerate(((0.45, (0.17, 0.22)), (0.85, (0.12, 0.12, 0.5)), (1.25, (0.17, 0.17, 0.24, 0.52)))):
        x = (i - 1) * w
        m.box((w - 0.002, D - 0.03, H - 0.03), (x, 0.015, (H - 0.03) / 2 + 0.005), mat=HINOKI, r=0.003, grain=2)
        m.box((w + (0.02 if i == 2 else 0.0), D + 0.01, 0.028), (x + (0.01 if i == 2 else 0), 0, H - 0.014), mat=HINOKI, r=0.005, seg=2, grain=0)
        m.box((w - 0.004, 0.012, H - 0.03), (x, f - 0.006, (H - 0.03) / 2 + 0.002), mat=BLACK, r=0)
        z = H - 0.04
        gap = (H - 0.05 - sum(cells)) / len(cells)
        for h in cells:
            zc = z - h / 2
            front(m, w - 0.05, h, (x, f - 0.008, zc), knob=False)
            if h > 0.3:         # door with a slatted window
                slats(m, x - 0.15, x + 0.15, 7, (0.018, 0.012, h - 0.12), f - 0.032, zc, BLACK, r=0)
            else:
                m.box((0.05, 0.006, 0.05), (x, f - 0.03, zc), (0, 45, 0), mat=BLACK, r=0.0015)
                m.lathe([(0.018, -0.004), (0.026, -0.004), (0.026, 0.004), (0.018, 0.004), (0.018, -0.004)], (x, f - 0.039, zc - 0.016), (80, 0, 0), n=12, mat=BLACK)
            z -= h + gap
        for s in (-1, 1):       # iron corner straps
            m.box((0.034, 0.006, 0.034), (x + s * (w / 2 - 0.018), f - 0.013, H - 0.047), mat=BLACK, r=0.001)
    m.box((3 * w - 0.03, D - 0.04, 0.03), (0, 0, 0.015), mat=BLACK, r=0.003)
    surfaces(m, [(-0.42, -0.08, 0.45), (-0.42, 0.1, 0.45), (0, -0.08, 0.85), (0, 0.1, 0.85), (0.33, 0, 1.25), (0.52, 0, 1.25)])
    return m


# ---------- lamps ----------
def andon(m, w, h, z0, post=0.02, nz=4, over=0.05, bars=1):
    """Square paper lantern in a black timber cage; the paper starts at z0."""
    q = w / 2
    m.box((w - post, w - post, h), (0, 0, z0 + h / 2), mat="shade", r=0.004, jitter=0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.box((post, post, z0 + h + over), (sx * q, sy * q, (z0 + h + over) / 2), mat=BLACK, r=0.002)
    for k in range(4):
        with m.at(rot=(0, 0, 90 * k)):
            for z in (z0, z0 + h):
                m.box((w - post, post * 0.9, post), (0, -q, z), mat=HINOKI, r=0.002)
            for i in range(1, nz):
                m.box((w - post, 0.006, 0.007), (0, -q + post / 2 - 0.002, z0 + h * i / nz), mat=BLACK, r=0)
            for i in range(bars):
                m.box((0.007, 0.008, h - post), (w * ((i + 1) / (bars + 1) - 0.5), -q + post / 2 - 0.002, z0 + h / 2), mat=BLACK, r=0)
    m.anchor("light_anchor", (0, 0, z0 + h * 0.55))


def floor_lamp_a():
    """Tall andon lantern."""
    m = model("floor_lamp_a")
    andon(m, 0.3, 1.05, 0.2, 0.024, 6, 0.06)
    m.box((0.27, 0.27, 0.016), (0, 0, 0.1), mat=HINOKI, r=0.003)
    return m


def floor_lamp_b():
    """Black post with a bracket arm and a hanging paper globe."""
    m = model("floor_lamp_b")
    x = -0.26
    m.box((0.34, 0.26, 0.036), (x + 0.05, 0, 0.018), mat=BLACK, r=0.006, seg=2)
    m.box((0.036, 0.036, 1.72), (x, 0, 0.88), mat=HINOKI, r=0.004)
    m.box((0.62, 0.028, 0.036), (x + 0.21, 0, 1.66), mat=BLACK, r=0.004)
    bar(m, (x, 0, 1.42), (x + 0.2, 0, 1.65), 0.018, 0.022, BLACK, r=0.003)
    peg(m, (x, -0.0165, 1.66), "y", 0.02)
    m.tube([(0.19, 0, 1.65), (0.19, 0, 1.41)], 0.004, n=5, mat=BLACK)
    lantern(m, 0.225, 0.4, (0.19, 0, 1.2), ribs=10, n=24)
    m.anchor("light_anchor", (0.19, 0, 1.2))
    return m


def desk_lamp_a():
    """Little andon box."""
    m = model("desk_lamp_a", ("desk",))
    andon(m, 0.15, 0.22, 0.045, 0.012, 3, 0.016)
    m.box((0.17, 0.17, 0.016), (0, 0, 0.022), mat=HINOKI, r=0.003)
    return m


def desk_lamp_b():
    """Oval paper lantern on three pegs over a hinoki disc."""
    m = model("desk_lamp_b", ("desk",))
    m.cyl(0.085, 0.022, (0, 0, 0.011), n=26, bev=0.005, mat=HINOKI)
    for k in range(3):
        a = math.radians(90 + 120 * k)
        m.tube([(0.05 * math.cos(a), 0.05 * math.sin(a), 0.02), (0.044 * math.cos(a), 0.044 * math.sin(a), 0.085)], 0.005, n=6, mat=BLACK)
    lantern(m, 0.105, 0.26, (0, 0, 0.21), ribs=8, n=20, mouth=0.46, power=0.45)
    m.anchor("light_anchor", (0, 0, 0.21))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/japanese_minimal/japanese_minimal.glb": models}
