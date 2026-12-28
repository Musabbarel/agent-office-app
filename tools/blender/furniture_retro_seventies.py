"""Furniture style "retro seventies": orange moulded shells and lacquer, avocado
corduroy, brown veneer, chrome tubes, tulip and mushroom bases, sunbursts and
wide ribs, smoked glass, bubble lamps.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours the slots primary (lacquer), secondary (chrome), accent
(corduroy). Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, PLAN, SEAT, TOP, circle, desk_anchors, dome, fillet, pad, ring, round_rect, shell,
                                       slab, spline, surfaces)
from furniture_japanese_minimal import book_stack, books, bowl, curved_rail, long_table_anchors, round_table_anchors, sofa_anchors, vase
from kit import Model, bmesh, lin, mat, xf
from mathutils import Vector

STYLE = "retro_seventies"
MATS = {
    "primary": mat("#d9632a", None, rough=0.36),
    "secondary": mat("#cdd0d5", "metal", 1.0, rough=0.45, metal=1.0),
    "accent": mat("#8f8a3a", "fabric", 0.25),
    "wood": mat("#9c5a34", "wood", 1.0, rough=0.85),
    "glass": mat("#4a2f20", None, rough=0.08, alpha=0.55, double=True),
    "shade": mat("#ffcf8f", None, rough=0.25, emit="#ff9d45", emit_strength=1.1),
}
LACQUER, CHROME, CORD, TEAK, CREAM = "primary", "secondary", "accent", "wood", "#f0e4cc"
WARM = ("#d9632a", "#8f8a3a", "#5a3524", "#e0a63a", "#efe2c6", "#a8432a", "#3f5a4c", "#c98a4a")
UPRIGHT = (90, 0, 0)        # prism outline (x, z) on a front face, extruded to the front


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- shapes ----------
def closed_spline(pts, n=5):
    """Smooth closed 2D curve through all points (Catmull-Rom)."""
    P, out = [Vector(p) for p in pts], []
    for i in range(len(P)):
        a, b, c, d = (P[(i + k - 1) % len(P)] for k in range(4))
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)))
    return out


def frame_sweep(m, inset, depth, t, loc=(0, 0, 0), rot=(0, 0, 0), mat=LACQUER, b=0.007, **kw):
    """Frame open to the front. inset(o) returns its (x, z) outline, moved o inwards."""
    sec = [(0, -depth / 2 + b), (b, -depth / 2), (t - b, -depth / 2), (t, -depth / 2 + b),
           (t, depth / 2 - b), (t - b, depth / 2), (b, depth / 2), (0, depth / 2 - b)]
    bm = bmesh.new()
    rows = []
    for o, y in sec:
        rows.append([bm.verts.new((x, y, z)) for x, z in inset(o)])
    k = len(rows[0])
    for i in range(8):
        for j in range(k):
            q = (j + 1) % k
            bm.faces.new((rows[i][j], rows[i][q], rows[(i + 1) % 8][q], rows[(i + 1) % 8][j]))
    m._bm(bm, mat, kw.pop("col", None), xf(loc, rot), **kw)


def hoop(m, w, h, r, depth, t, loc=(0, 0, 0), rot=(0, 0, 0), mat=LACQUER, n=4, b=0.007, **kw):
    """Moulded frame with round corners; w x h outside, wall t."""
    frame_sweep(m, lambda o: round_rect(w - 2 * o, h - 2 * o, max(r - o, 0.002), n), depth, t, loc, rot, mat, b, **kw)


def fluted(m, outline, z0, z1, ribs, depth=0.02, per=4, mat=LACQUER, r=0.0, loc=(0, 0, 0), **kw):
    """Upright body whose wall is a row of round ribs, bulging out of a closed outline."""
    P = [Vector(p) for p in outline]
    L = [0.0]
    for a, b in zip(P, P[1:] + P[:1]):
        L.append(L[-1] + (b - a).length)
    out, i = [], 0
    for k in range(ribs * per):
        s = L[-1] * k / (ribs * per)
        while L[i + 1] < s:
            i += 1
        a, b = P[i], P[(i + 1) % len(P)]
        d = (b - a).normalized()
        p = a.lerp(b, (s - L[i]) / max(L[i + 1] - L[i], 1e-9)) + Vector((d.y, -d.x)) * depth * abs(math.sin(math.pi * k / per)) ** 0.7
        out.append((p.x, p.y))
    m.prism(out, z1 - z0, (loc[0], loc[1], loc[2] + z0), mat=mat, r=r, **kw)


def trumpet(m, foot, neck, top, h, loc=(0, 0, 0), mat=LACQUER, n=32, **kw):
    """Tulip pedestal: wide thin foot, slim neck, flared top."""
    p = [(0, 0), (foot * 0.97, 0), (foot, 0.006), (foot * 0.98, 0.014), (foot * 0.8, 0.026), (foot * 0.5, 0.05), (neck + (foot - neck) * 0.18, 0.1),
         (neck * 1.12, h * 0.3), (neck, h * 0.5), (neck * 1.15, h * 0.72), (neck + (top - neck) * 0.3, h * 0.88), (neck + (top - neck) * 0.65, h * 0.96), (top, h), (0, h)]
    m.lathe(p, loc, n=n, mat=mat, **kw)


def veneer_top(m, outline, inner, z=TOP, t=0.05, col=None):
    """Lacquered slab with an inlaid veneer field, so that the edge shows as a band."""
    slab(m, outline, z - 0.0015, t, LACQUER, r=0.012, col=col)
    slab(m, inner, z, 0.012, TEAK, r=0.0012, seg=1, grain=0)


def sunburst(m, r, z, n, loc=(0, 0), tints=("#ffffff", "#d6b8a2", "#ab8670"), r0=0.0, mat=TEAK, turn=0.0):
    """Flat veneer rays around a centre."""
    x0, y0 = loc
    for k in range(n):
        a = [2 * math.pi * (k + q / 2) / n + turn for q in range(3)]
        out = [(x0 + r * math.cos(t), y0 + r * math.sin(t), z) for t in a]
        ins = [(x0 + r0 * math.cos(t), y0 + r0 * math.sin(t), z) for t in a[::-1]] if r0 else [(x0, y0, z)]
        V = out + ins
        m.add(V, [tuple(range(len(V)))], mat, tints[k % len(tints)], jitter=0.02)


def tint(m, first, col):
    """Multiply the vertex colour of everything added since corner `first`."""
    if col:
        c = lin(col)
        m.col[first:] = [(*(a * b for a, b in zip(v, c)), 1.0) for v in m.col[first:]]


def soft_front(m, w, h, loc, t=0.018, r=0.03, mat=LACQUER, col=None, **kw):
    """Drawer front with round corners; loc is the centre of its back face."""
    m.prism(round_rect(w, h, r, 3), t, loc, UPRIGHT, mat=mat, r=0.005, col=col, **kw)


def knob(m, loc, r=0.018):
    x, y, z = loc
    m.lathe([(0, -0.002), (r * 0.5, -0.002), (r * 0.45, 0.01), (r, 0.018), (r * 0.9, 0.026), (0, 0.03)], (x, y, z), UPRIGHT, n=12, mat=CHROME)


def chrome_star(m, top, arms=5, reach=0.29):
    """Swept chrome star with ball castors and a stepped column."""
    for i in range(arms):
        with m.at(rot=(0, 0, 90 + 360 / arms * i)):
            m.tube([p[:] for p in spline([(0, 0, 0.115), (0, -0.09, 0.108), (0, -reach + 0.02, 0.07), (0, -reach, 0.05)], 2)], 0.015, n=7, mat=CHROME)
            m.ball(0.027, (0, -reach, 0.027), n=10, rings=6, mat=CHROME)
    m.lathe([(0, 0.08), (0.045, 0.08), (0.05, 0.1), (0.035, 0.14), (0.03, 0.22), (0.02, 0.23), (0.02, top), (0, top)], n=14, mat=CHROME)


def ribbed_seat(m, path, w, t, ribs, rib, **kw):
    """Channelled upholstery along a (y, z) side curve."""
    return shell(m, spline(path, 4), w, t, CORD, ribs=ribs, rib=rib, per=3, nu=1, e=min(t * 0.4, 0.06), **kw)


# ---------- desks ----------
def desk_a():
    """Racetrack top on two fat moulded hoops with a shelf inside."""
    m = model("desk_a")
    veneer_top(m, round_rect(1.94, 0.92, 0.24, 7), round_rect(1.87, 0.85, 0.205, 7))
    for s in (-1, 1):
        x = s * 0.66
        hoop(m, 0.42, 0.698, 0.13, 0.66, 0.05, (x, 0, 0.349), b=0.014, n=5)
        m.box((0.325, 0.6, 0.02), (x, 0, 0.38), mat=TEAK, r=0.004, grain=1)
    # drawer in the right hoop
    m.box((0.31, 0.5, 0.15), (0.66, 0.02, 0.475), mat=TEAK, r=0.003)
    soft_front(m, 0.31, 0.15, (0.66, -0.23, 0.475), r=0.035)
    knob(m, (0.66, -0.248, 0.475))
    m.box((0.92, 0.03, 0.2), (0, 0.24, 0.58), mat=TEAK, r=0.006, grain=0)
    desk_anchors(m, -0.46, spots=((-0.7, -0.2), (0.7, -0.2), (-0.7, 0.2), (0.7, 0.2), (-0.44, 0.05), (0.44, 0.05)))
    return m


def drawer_drum(m, loc, r=0.23, z1=0.7, n=4, col=CREAM):
    """Round stack of moulded drawers."""
    x, y = loc
    p, h = [(0, 0.012), (r * 0.9, 0.012)], (z1 - 0.02) / n
    for i in range(n):
        z = 0.02 + i * h
        p += [(r - 0.014, z), (r, z + 0.012), (r, z + h - 0.016), (r - 0.014, z + h - 0.004)]
    m.lathe([*p, (0, z1)], (x, y, 0), n=24, mat="gloss", col=col)
    m.cyl(r * 0.85, 0.014, (x, y, 0.007), n=24, mat=CHROME)
    for i in range(n):
        m.tube([(x + r * math.sin(a) * 1.012, y - r * math.cos(a) * 1.012, 0.02 + (i + 0.62) * h) for a in (-0.2, -0.1, 0, 0.1, 0.2)], 0.008, n=6, mat=CHROME)


def desk_b():
    """Kidney-shaped lacquer top on a tulip foot and a round drawer stack."""
    m = model("desk_b")
    shape = closed_spline([(0, -0.40), (0.42, -0.45), (0.76, -0.47), (0.98, -0.28), (0.97, 0.08), (0.72, 0.38), (0.3, 0.47), (-0.3, 0.47), (-0.72, 0.38), (-0.97, 0.08), (-0.98, -0.28), (-0.76, -0.47), (-0.42, -0.45)], 3)
    slab(m, shape, TOP, 0.045, LACQUER, r=0.014, seg=3)
    with m.at(scale=(0.86, 0.82, 1)):
        slab(m, shape, 0.706, 0.016, "gloss", r=0.003, seg=1, col=CREAM)
    trumpet(m, 0.31, 0.05, 0.2, 0.69, (-0.58, 0, 0), "gloss", col=CREAM)
    drawer_drum(m, (0.62, 0.0), 0.25, 0.692)
    m.tube([(-0.55, 0.02, 0.5), (0.0, 0.2, 0.5), (0.45, 0.1, 0.5)], 0.011, mat=CHROME)
    desk_anchors(m, -0.40, spots=((-0.72, -0.2), (0.72, -0.2), (-0.66, 0.2), (0.66, 0.2), (-0.42, 0.05), (0.42, 0.05)))
    return m


def desk_lead_a():
    """Bow-back executive desk on two ribbed drums with a ribbed screen."""
    m = model("desk_lead_a")

    def top(o):
        arc = [((1.2 - o) * (1 - k / 6), 0.36 - o + 0.2 * (1 - (1 - k / 6) ** 2)) for k in range(13)]
        return fillet([(-1.2 + o, -0.52 + o), (1.2 - o, -0.52 + o), *arc], 0.13 - o, 4, closed=True)

    veneer_top(m, top(0), top(0.045), t=0.058)
    for s in (-1, 1):
        body = round_rect(0.54, 0.76, 0.17, 6)
        x = s * 0.78
        fluted(m, body, 0.05, 0.694, 24, 0.022, 3, loc=(x, 0, 0))
        slab(m, [(x + a, b) for a, b in round_rect(0.48, 0.7, 0.14, 4)], 0.05, 0.05, CHROME, r=0.004, seg=1)
        z = 0.665
        for h in (0.13, 0.17, 0.24):
            soft_front(m, 0.34, h, (x, -0.38, z - h / 2), 0.034, 0.028, TEAK, grain=0)
            knob(m, (x, -0.414, z - h / 2))
            z -= h + 0.012
    arc = [(0.6 * (k / 5 - 1), 0.3 + 0.09 * (1 - (k / 5 - 1) ** 2)) for k in range(11)]
    with m.at(rot=PLAN):
        shell(m, arc, 0.5, 0.05, LACQUER, ribs=12, rib=0.014, per=3, e=0.01, nu=1, shift=lambda s: 0.44)
    desk_anchors(m, -0.52, back=0.2, spots=((-0.9, -0.25), (0.9, -0.25), (-0.9, 0.16), (0.9, 0.16), (-0.6, 0.0), (0.6, 0.0), (-0.5, 0.33), (0.5, 0.33)))
    return m


def desk_lead_b():
    """One bent sheet from floor to floor with racing stripes over the corners."""
    m = model("desk_lead_b")
    hx, z = 1.15, TOP - 0.025
    path = fillet([(-hx, 0.0), (-hx, z), (hx, z), (hx, 0.0)], 0.15, 5)
    strips = [(-0.525, 0.02, TEAK, None), (0.02, 0.10, LACQUER, None), (0.10, 0.17, LACQUER, "#ffc9a0"), (0.17, 0.24, LACQUER, "#96685c"), (0.24, 0.525, TEAK, None)]
    for a, b, k, col in strips:
        first = len(m.col)
        with m.at((0, (a + b) / 2, 0), (0, 0, 90)):
            shell(m, path, b - a - 0.001, 0.05, k, e=0.005, nu=1)
        tint(m, first, col)
    # pedestal on ball castors and a chrome back rail
    x = 0.8
    slab(m, [(x + a, b) for a, b in round_rect(0.44, 0.74, 0.07, 4)], 0.64, 0.57, LACQUER, r=0.012)
    z = 0.62
    for h in (0.12, 0.16, 0.22):
        soft_front(m, 0.39, h, (x, -0.366, z - h / 2), 0.022, 0.03, col="#ffc9a0")
        knob(m, (x, -0.388, z - h / 2))
        z -= h + 0.012
    for sx in (-1, 1):
        for y in (-0.28, 0.28):
            m.ball(0.035, (x + sx * 0.15, y, 0.035), n=10, rings=6, mat=CHROME)
    m.box((0.32, 0.56, 0.022), (x, 0, 0.066), mat=CHROME, r=0.004)
    for z in (0.3, 0.45, 0.6):
        m.tube([(-hx, 0.42, z), (hx, 0.42, z)], 0.012, mat=CHROME)
    # left: open cube shelf
    hoop(m, 0.42, 0.42, 0.08, 0.6, 0.028, (-0.9, 0.02, 0.48))
    desk_anchors(m, -0.525, back=0.24, spots=((-0.95, -0.24), (0.9, -0.24), (-0.95, 0.2), (0.95, 0.2), (-0.6, -0.05), (0.6, -0.05), (-0.55, 0.38), (0.55, 0.38)))
    return m


# ---------- chairs ----------
def office_chair_a():
    """High moulded egg shell with a corduroy lining on a chrome star."""
    m = model("office_chair_a")
    chrome_star(m, 0.39)
    m.cyl(0.11, 0.025, (0, 0, 0.392), n=20, mat=CHROME)
    side = spline([(-0.27, 0.385), (-0.24, 0.408), (-0.16, 0.415), (0.03, 0.412), (0.15, 0.43), (0.23, 0.50), (0.275, 0.64), (0.31, 0.82), (0.335, 1.0), (0.335, 1.12)], 2)
    wide = lambda s: 0.55 + 0.05 * math.sin(math.pi * min(1, s * 1.1))
    shell(m, side, 0.58, 0.022, LACQUER, e=0.008, cr=0.2, bow=0.085, nu=6, width=wide)
    lining = [(y - 0.024 * min(1, max(0, (z - 0.42) / 0.12)), z + 0.03 * (1 - min(1, max(0, (z - 0.42) / 0.12)))) for y, z in side][1:-1]
    shell(m, lining, 0.5, 0.032, CORD, e=0.013, cr=0.17, bow=0.055, nu=4, ribs=11, rib=0.007, per=2)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Low chair of fat corduroy rolls between two chrome loops."""
    m = model("office_chair_b")
    chrome_star(m, 0.37)
    m.box((0.5, 0.05, 0.02), (0, 0.0, 0.372), mat=CHROME, r=0.005)
    ribbed_seat(m, [(-0.27, 0.39), (-0.2, 0.41), (0.0, 0.41), (0.14, 0.415), (0.235, 0.47), (0.27, 0.6), (0.3, 0.76), (0.325, 0.93)], 0.5, 0.1, 11, 0.022)
    for s in (-1, 1):
        x = s * 0.31
        with m.at((x, 0, 0)):
            m.tube([(0, y, z) for y, z in fillet([(-0.2, 0.40), (0.22, 0.40), (0.26, 0.672), (-0.2, 0.672)], 0.1, 4, closed=True)], 0.012, mat=CHROME, closed=True)
        m.tube([(s * 0.24, 0, 0.372), (x, 0, 0.40)], 0.012, mat=CHROME)
        m.tube([(s * 0.23, 0.262, 0.6), (x, 0.25, 0.6)], 0.01, n=6, mat=CHROME)
        with m.at((x, 0.02, 0.678), (0, 0, 0)):
            pad(m, (0.05, 0.27, 0.034), r=0.015, crown=0.002, grid=(1, 1), mat=CORD)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Tulip chair: one-piece shell on a trumpet foot, round cushion."""
    m = model("meeting_chair_a")
    trumpet(m, 0.25, 0.028, 0.12, 0.405, n=28)
    side = spline([(-0.25, 0.445), (-0.2, 0.42), (-0.1, 0.412), (0.06, 0.412), (0.16, 0.44), (0.22, 0.53), (0.255, 0.67), (0.29, 0.82)], 3)
    wide = lambda s: 0.52 - 0.13 * max(0, s - 0.35) ** 1.2 / 0.6
    shell(m, side, 0.52, 0.02, LACQUER, e=0.007, cr=0.17, bow=0.085, nu=6, width=wide)
    m.lathe([(0, 0), (0.15, 0), (0.185, 0.01), (0.195, 0.022), (0.17, 0.038), (0.08, 0.046), (0, 0.047)], (0, -0.03, 0.416), n=22, mat=CORD)
    m.ball(0.012, (0, -0.03, 0.461), n=8, rings=4, mat=CORD)
    ring(m, 0.254, 0.01, 0.0, 0.01, CHROME, n=28)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Cantilever chair moulded in a single wave."""
    m = model("meeting_chair_b")
    path = spline([(0.27, 0.044), (0.12, 0.049), (-0.03, 0.10), (-0.13, 0.2), (-0.2, 0.33), (-0.262, 0.40), (-0.235, 0.435), (-0.15, 0.432), (0.02, 0.422), (0.15, 0.435), (0.215, 0.50), (0.25, 0.62), (0.29, 0.76), (0.34, 0.87)], 3)
    wide = lambda s: 0.5 - 0.1 * math.exp(-((s - 0.27) / 0.12) ** 2) - 0.05 * max(0, s - 0.75) / 0.25
    shell(m, path, 0.5, 0.024, LACQUER, e=0.009, cr=0.08, bow=0.035, nu=6, width=wide)
    pad(m, (0.36, 0.34, 0.03), (0, -0.03, 0.445), r=0.013, crown=0.004, grid=(3, 3), rs=1, mat=CORD)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Ribbed foam landscape: three slouchy modules between two fat arms."""
    m = model("sofa_a")
    seats = (-0.67, 0, 0.67)
    for x in seats:
        with m.at((x, 0, 0)):
            ribbed_seat(m, [(-0.38, 0.09), (-0.415, 0.22), (-0.36, 0.335), (-0.22, 0.368), (0.0, 0.365), (0.13, 0.39), (0.215, 0.50), (0.27, 0.64), (0.335, 0.70), (0.395, 0.62)], 0.665, 0.185, 11, 0.034)
            pad(m, (0.64, 0.68, 0.26), (0, 0.0, 0.18), r=0.04, crown=0, grid=(1, 1), rs=1, mat=CORD)
            pad(m, (0.64, 0.2, 0.6), (0, 0.345, 0.35), r=0.05, crown=0, grid=(1, 1), rs=1, mat=CORD)
    for s in (-1, 1):
        x = s * 1.09
        pad(m, (0.2, 0.9, 0.5), (x, -0.01, 0.33), r=0.085, crown=0.004, grid=(1, 1), rs=2, mat=CORD)
        for z in (0.24, 0.40):      # stitched channels around the arm
            m.tube([(x + a, -0.01 + b, z) for a, b in round_rect(0.2, 0.9, 0.085, 3)], 0.006, n=5, mat=CORD, closed=True, col="#b8b8b8")
    m.box((2.2, 0.74, 0.09), (0, 0.0, 0.045), mat=TEAK, r=0.006)
    for x, a, col in ((-0.8, 10, "#e08a2e"), (0.78, -12, "#a8432a")):
        m.cushion((0.42, 0.42, 0.14), (x, 0.07, 0.66), (58, 0, a), mat="fabric", col=col, n=6)
    sofa_anchors(m, seats, -0.18)
    return m


def sofa_b():
    """Moulded tub casing with loose cushions and stacked back rolls."""
    m = model("sofa_b")
    W, D = 1.13, 0.42
    plan = fillet([(-W, -D), (-W, D), (W, D), (W, -D)], 0.24, 7)
    curved_rail(m, plan, 0.5, 0.055, 0.345, LACQUER, cr=0.06)
    slab(m, round_rect(2.2, 0.8, 0.2, 5), 0.27, 0.17, LACQUER, r=0.01, seg=1)
    slab(m, round_rect(2.06, 0.66, 0.16, 4), 0.1, 0.1, CHROME, r=0.004, seg=1)
    seats = (-0.715, 0, 0.715)
    for x in seats:
        pad(m, (0.705, 0.68, 0.2), (x, -0.09, 0.36), r=0.06, crown=0.012, grid=(3, 3), mat=CORD)
    for y, z, r, w in ((0.29, 0.53, 0.1, 1.98), (0.315, 0.68, 0.085, 1.86)):      # rolls, one per seat
        for k in (-1, 0, 1):
            h = w / 3
            m.lathe([(0, -h / 2), (r * 0.6, -h / 2), (r * 0.93, -h / 2 + 0.02), (r, -h / 2 + 0.06), (r, h / 2 - 0.06), (r * 0.93, h / 2 - 0.02), (r * 0.6, h / 2), (0, h / 2)],
                    (k * h, y, z), AXIS["x"], n=14, mat=CORD)
    for s in (-1, 1):            # arm rolls
        m.lathe([(0, -0.27), (0.05, -0.265), (0.065, -0.24), (0.068, 0), (0.065, 0.24), (0.05, 0.265), (0, 0.27)], (s * 1.115, -0.13, 0.615), AXIS["y"], n=12, mat=CORD)
    sofa_anchors(m, seats)
    return m


def egg_wall(m, a, c, zc, z0, rim, t, mat_in=CORD, n=28, k=7):
    """Egg shell cut open along rim(angle); lacquer outside, lined inside."""
    def layer(o):
        rows = []
        for j in range(k + 1):
            row = []
            for i in range(n):
                th = 2 * math.pi * i / n
                z = z0 + (rim(th) - z0) * j / k
                q = (a - o) * math.sqrt(max(0.02, 1 - ((z - zc) / c) ** 2))
                row.append((q * math.cos(th), q * math.sin(th), z))
            rows.append(row)
        return rows

    def skin(rows, flip, mat):
        V = [v for r in rows for v in r]
        F = []
        for j in range(len(rows) - 1):
            for i in range(n):
                q = (j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i)
                F.append(q[::-1] if flip else q)
        m.add(V, F, mat)

    out, ins = layer(0), layer(t)
    lip = [((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2] + t * 0.45) for p, q in zip(out[-1], ins[-1])]
    skin(out + [lip, ins[-1]], False, LACQUER)
    skin(ins, True, mat_in)


def armchair_a():
    """Egg pod on a trumpet foot, cut open at the front."""
    m = model("armchair_a")
    trumpet(m, 0.3, 0.05, 0.2, 0.2)
    ring(m, 0.304, 0.012, 0, 0.011, CHROME, n=32)
    rim = lambda th: 0.415 + 0.47 * ((1 + math.sin(th)) / 2) ** 1.35
    m.lathe([(0, 0.17), (0.18, 0.17), (0.25, 0.19), (0.306, 0.24)], n=28, mat=LACQUER)
    egg_wall(m, 0.425, 0.5, 0.575, 0.23, rim, 0.045)
    m.lathe([(0, 0), (0.31, 0), (0.35, 0.03), (0.36, 0.07), (0.345, 0.12), (0.29, 0.15), (0.15, 0.158), (0, 0.16)], (0, -0.005, 0.30), n=28, mat=CORD)
    m.cushion((0.42, 0.34, 0.13), (0, 0.235, 0.62), (72, 0, 0), mat=CORD, n=6)
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


def armchair_b():
    """Lounge chair of fat rolls slung in a wide chrome tube sled."""
    m = model("armchair_b")
    ribbed_seat(m, [(-0.36, 0.31), (-0.3, 0.355), (-0.1, 0.365), (0.08, 0.37), (0.19, 0.43), (0.255, 0.57), (0.32, 0.74), (0.375, 0.9)], 0.6, 0.18, 9, 0.045)
    for s in (-1, 1):
        x = s * 0.36
        loop = fillet([(-0.36, 0.016), (0.36, 0.016), (0.33, 0.6), (-0.36, 0.6)], 0.13, 5, closed=True)
        m.tube([(x, y, z) for y, z in loop], 0.016, mat=CHROME, closed=True)
        pad(m, (0.07, 0.42, 0.045), (x, -0.02, 0.617), r=0.019, crown=0.002, grid=(1, 1), mat=CORD)
    for y, z in ((-0.25, 0.285), (0.12, 0.29), (0.335, 0.6)):
        m.tube([(-0.36, y, z), (0.36, y, z)], 0.013, mat=CHROME)
    for s in (-1, 1):           # hangers from the cross tubes to the loops
        m.tube([(s * 0.36, -0.36, 0.285), (s * 0.36, 0.345, 0.29)], 0.012, mat=CHROME)
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Oval veneer top on two lacquered tulip feet."""
    m = model("meeting_table_a")

    def oval(o, n=44):
        a, b, e = 1.4 - o, 0.62 - o, 0.74
        P = [(2 * math.pi * k / n) for k in range(n)]
        return [(a * math.copysign(abs(math.cos(t)) ** e, math.cos(t)), b * math.copysign(abs(math.sin(t)) ** e, math.sin(t))) for t in P]

    veneer_top(m, oval(0), oval(0.05))
    for s in (-1, 1):
        x = s * 0.68
        trumpet(m, 0.37, 0.065, 0.34, 0.702, (x, 0, 0), n=28)
        ring(m, 0.375, 0.014, 0, 0.012, CHROME, n=36, loc=(x, 0, 0))
        m.cyl(0.05, 0.01, (x * 0.5, 0, TOP - 0.003), n=16, bev=0.003, mat=CHROME)     # cable grommets
    long_table_anchors(m, 2.8, 1.24, (-0.8, 0, 0.8), inset=0.22)
    return m


def meeting_table_b():
    """Round sunburst veneer top on a ribbed mushroom column."""
    m = model("meeting_table_b")
    R = 0.82
    slab(m, circle(R, 48), TOP - 0.0015, 0.055, LACQUER, r=0.016, seg=3)
    sunburst(m, R - 0.045, TOP, 24, r0=0.12)
    m.cyl(0.115, 0.006, (0, 0, TOP - 0.002), n=28, bev=0.002, mat=LACQUER)
    m.lathe([(0, 0.55), (0.2, 0.55), (0.3, 0.6), (0.45, 0.66), (0.56, 0.695), (0, 0.6955)], n=36, mat=LACQUER)
    fluted(m, circle(0.24, 48), 0.05, 0.58, 14, 0.035)
    m.lathe([(0, 0), (0.45, 0), (0.465, 0.012), (0.45, 0.03), (0.36, 0.05), (0.29, 0.075), (0, 0.075)], n=40, mat=CHROME)
    round_table_anchors(m, R)
    return m


def coffee_table_a():
    """Smoked glass disc on three lacquered mushrooms."""
    m = model("coffee_table_a")
    z = 0.38
    slab(m, circle(0.5, 48), z, 0.016, "glass", r=0.004, seg=1)
    for k in range(3):
        a = math.radians(90 + 120 * k)
        x, y = 0.25 * math.cos(a), 0.25 * math.sin(a)
        m.lathe([(0, 0), (0.1, 0), (0.105, 0.01), (0.085, 0.03), (0.05, 0.08), (0.042, 0.16), (0.05, 0.22), (0.09, 0.235), (0.165, 0.24), (0.185, 0.255), (0.18, 0.285), (0.14, 0.325), (0.07, 0.348), (0, 0.353)],
                (x, y, 0), n=18, mat=LACQUER, col=("#ffffff", "#ffc9a0", "#96685c")[k])
        m.cyl(0.028, 0.013, (x, y, z - 0.0225), n=14, bev=0.003, mat=CHROME)
    surfaces(m, [(-0.25, -0.14, z), (0.25, -0.14, z), (0, 0.24, z), (0, 0, z), (0, -0.32, z)])
    return m


def coffee_table_b():
    """Low ribbed drum with a sunburst top."""
    m = model("coffee_table_b")
    z, R = 0.36, 0.5
    fluted(m, circle(R - 0.05, 64), 0.05, z - 0.045, 22, 0.035)
    m.cyl(R - 0.09, 0.052, (0, 0, 0.026), n=32, mat=CHROME)
    slab(m, circle(R, 44), z - 0.0015, 0.045, LACQUER, r=0.014, seg=2)
    sunburst(m, R - 0.035, z, 16)
    surfaces(m, [(-0.22, -0.14, z), (0.22, -0.1, z), (0.0, 0.25, z), (0, 0, z), (-0.28, 0.14, z)])
    return m


def side_table_a():
    """Little tulip table with a veneer top."""
    m = model("side_table_a")
    z = 0.54
    slab(m, circle(0.25, 36), z - 0.0015, 0.028, LACQUER, r=0.01)
    sunburst(m, 0.228, z, 12)
    trumpet(m, 0.2, 0.026, 0.12, z - 0.0285, n=28)
    ring(m, 0.204, 0.01, 0, 0.01, CHROME, n=28)
    surfaces(m, [(0, 0, z), (-0.1, -0.08, z), (0.11, 0.07, z)])
    return m


def side_table_b():
    """Bubble column: three stacked bulges and a chrome-rimmed tray."""
    m = model("side_table_b")
    z, p = 0.48, [(0, 0), (0.13, 0)]
    for i in range(3):
        for k in range(7):
            a = math.pi * k / 6
            p.append((0.145 + 0.055 * math.sin(a), 0.01 + 0.148 * i + 0.074 * (1 - math.cos(a))))
    m.lathe([*p, (0.12, z - 0.02), (0, z - 0.02)], n=30, mat=LACQUER)
    m.lathe([(0, z - 0.022), (0.205, z - 0.022), (0.215, z - 0.012), (0.215, z + 0.012), (0.205, z + 0.012), (0.2, z), (0, z)], n=32, mat=CHROME)
    surfaces(m, [(0, 0, z), (-0.08, -0.07, z), (0.09, 0.05, z)])
    return m


# ---------- storage ----------
def bookshelf_a():
    """Wall of moulded cells with round corners, full of books."""
    m = model("bookshelf_a")
    w, h, D, z0 = 0.62, 0.45, 0.34, 0.07
    dark = {(0, 1), (1, 2), (0, 3)}
    for c in range(2):
        for r in range(4):
            x, z = (c - 0.5) * w, z0 + h * (r + 0.5)
            hoop(m, w - 0.002, h - 0.002, 0.1, D, 0.026, (x, 0, z), n=3, b=0.006)
            m.box((w - 0.05, 0.01, h - 0.05), (x, D / 2 - 0.02, z), mat=LACQUER, r=0, col="#96685c" if (c, r) in dark else "#ffc9a0")
    for sx in (-1, 1):
        for y in (-0.11, 0.11):
            m.cyl(0.022, z0 + 0.004, (sx * 0.5, y, z0 / 2 + 0.002), n=12, mat=CHROME)
    y, dp = -0.13, 0.24
    base = lambda r: z0 + h * r + 0.025
    span = lambda c: ((c - 1) * w + 0.075, c * w - 0.075)
    for c, r, a, b, lean in ((0, 0, 0, 1, True), (1, 0, 0.45, 1, False), (0, 1, 0, 0.55, True), (1, 1, 0, 1, True), (0, 2, 0.4, 1, False), (1, 2, 0, 0.6, True), (0, 3, 0, 1, True), (1, 3, 0.5, 1, False)):
        x0, x1 = span(c)
        books(m, x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, y, base(r), 0.34, dp, WARM, lean)
    vase(m, (0.15, -0.02, base(0)), 0.27, "#e0a63a")
    top = book_stack(m, -0.14, y, base(1), 3, 0.2)
    m.ball(0.05, (-0.14, -0.05, top + 0.048), n=14, rings=8, mat="paint", col="#efe2c6")
    vase(m, (-0.5, -0.02, base(2)), 0.24, "#8f8a3a", prof=((0.6, 0), (1.0, 0.2), (1.05, 0.4), (0.35, 0.6), (0.3, 0.8), (0.5, 1.0)))
    top = book_stack(m, 0.47, y, base(2), 4, 0.17)
    book_stack(m, 0.17, y, base(3), 2, 0.2)
    bowl(m, (0.17, -0.05, base(3) + 0.062), 0.07, "#5a3524")
    H = z0 + 4 * h
    surfaces(m, [(x, 0, H) for x in (-0.42, 0, 0.42)])
    return m


def bookshelf_b():
    """Round-ended boards stacked on fat turned bobbins."""
    m = model("bookshelf_b")
    levels = [0.12, 0.54, 0.96, 1.38, 1.80]
    plan = round_rect(1.4, 0.36, 0.175, 5)
    for i, z in enumerate(levels):
        slab(m, plan, z, 0.034, TEAK, r=0.007, seg=1, grain=0)
        g = 0.386 if i else 0.086
        z0 = z - 0.034 - g
        for sx in (-1, 1):
            q = [(0, 0), (0.07, 0), (0.075, 0.01), (0.06, 0.03), (0.034, 0.075), (0.03, 0.13), (0.052, 0.165), (0.058, g / 2)] if i else [(0, 0), (0.08, 0), (0.095, 0.02), (0.1, g / 2)]
            m.lathe(q + [(r, g - h) for r, h in q[-2::-1]], (sx * 0.5, 0, z0), n=12, mat=LACQUER)
    books(m, -0.4, 0.02, -0.12, levels[1], 0.3, 0.22, WARM, True)
    vase(m, (0.22, 0, levels[2]), 0.25, "#8f8a3a", prof=((0.6, 0), (1.0, 0.2), (1.05, 0.4), (0.35, 0.6), (0.3, 0.8), (0.5, 1.0)))
    top = book_stack(m, -0.2, -0.09, levels[3], 3)
    m.ball(0.055, (-0.2, -0.01, top + 0.052), n=14, rings=8, mat="paint", col="#e0a63a")
    free = [(-0.2, 0), (0.2, 0), (0.25, 1), (0.62, 1), (-0.3, 2), (0, 2), (0.62, 2), (0.1, 3), (0.32, 3), (-0.45, 4), (0, 4), (0.45, 4)]
    surfaces(m, [(x, 0, levels[i]) for x, i in free])
    return m


def ray_panel(m, w, h, n, loc, t=0.014, tints=("#ffffff", "#d6b8a2", "#ab8670")):
    """Half sunburst that fills a w x h panel; rays start at the middle of the lower edge."""
    x0, y0, z0 = loc

    def edge(a):
        c, s = math.cos(a), math.sin(a)
        k = min(w / 2 / max(abs(c), 1e-6), h / max(s, 1e-6))
        return (c * k, s * k)

    corner = math.atan2(h, w / 2)
    r0 = 0.05
    for i in range(n):
        a, b = math.pi * i / n + 0.004, math.pi * (i + 1) / n - 0.004
        P = [edge(a)] + [edge(q) for q in (corner, math.pi - corner) if a < q < b] + [edge(b)]
        P += [(r0 * math.cos(b), r0 * math.sin(b)), (r0 * math.cos(a), r0 * math.sin(a))]
        m.prism(P, t, (x0, y0, z0), UPRIGHT, mat=TEAK, r=0.0025, col=tints[min(i, n - 1 - i) % len(tints)], jitter=0.02)


def cabinet_a():
    """Long sideboard: sunburst doors, a bank of lacquer drawers, chrome sled."""
    m = model("cabinet_a")
    W, D, z0, z1 = 1.75, 0.46, 0.2, 0.76
    zc, h = (z0 + z1) / 2, z1 - z0
    hoop(m, W, h, 0.09, D, 0.03, (0, 0, zc), mat=TEAK, n=5, b=0.008)
    f = -D / 2 + 0.045
    m.box((W - 0.05, D - 0.07, h - 0.05), (0, 0.02, zc), mat=TEAK, r=0, col="#6a4a3a")
    ih = h - 0.066
    ray_panel(m, 1.06, ih, 14, (-0.30, f, z0 + 0.033))
    for s in (-1, 1):
        m.prism([(s * 0.004 + s * 0.042 * math.sin(math.pi * k / 8), 0.042 * -math.cos(math.pi * k / 8) + 0.042) for k in range(9)], 0.02, (-0.30, f, zc - 0.05), UPRIGHT, mat=CHROME, r=0.003)
    dh = (ih - 0.02) / 3
    for i in range(3):
        z = z0 + 0.033 + dh / 2 + i * (dh + 0.01)
        soft_front(m, 0.56, dh, (0.525, f, z), 0.022, 0.03)
        knob(m, (0.525, f - 0.022, z))
    for s in (-1, 1):
        x = s * 0.66
        m.tube([(x, y, z) for y, z in fillet([(-0.17, z0 + 0.005), (-0.17, 0.014), (0.17, 0.014), (0.17, z0 + 0.005)], 0.05)], 0.014, mat=CHROME)
    surfaces(m, [(x, 0, z1) for x in (-0.62, -0.31, 0, 0.31, 0.62)])
    return m


def cabinet_b():
    """Tower of moulded drawers with recessed grips and a tray top."""
    m = model("cabinet_b")
    W, D, h, z0 = 0.84, 0.48, 0.255, 0.085
    for i in range(4):
        z = z0 + i * (h + 0.012)
        slab(m, round_rect(W, D, 0.1, 4), z + h, h, LACQUER, r=0.018)
        if i < 3:
            slab(m, round_rect(W - 0.05, D - 0.05, 0.08, 4), z + h + 0.013, 0.014, LACQUER, r=0, col="#5a4038")
        zc = z + h / 2
        soft_front(m, W - 0.2, h - 0.06, (0, -D / 2 + 0.004, zc), 0.02, 0.05, "gloss", CREAM)
        m.prism(round_rect(0.2, 0.036, 0.017, 4), 0.006, (0, -D / 2 - 0.012, zc + 0.045), UPRIGHT, mat="gloss", col="#5a3524", r=0.002)
        m.tube([(-0.085, -D / 2 - 0.022, zc + 0.034), (0.085, -D / 2 - 0.022, zc + 0.034)], 0.006, n=6, mat=CHROME)
    H = z0 + 4 * h + 0.036
    m.tube([(x, y, H + 0.004) for x, y in round_rect(W - 0.05, D - 0.05, 0.08, 5)], 0.009, n=6, mat=LACQUER, closed=True)
    for sx in (-1, 1):
        for y in (-0.15, 0.15):
            m.ball(0.036, (sx * 0.3, y, 0.036), n=12, rings=6, mat=CHROME)
            m.cyl(0.014, 0.03, (sx * 0.3, y, 0.076), n=8, mat=CHROME)
    surfaces(m, [(-0.27, 0, H), (0, 0, H), (0.27, 0, H)])
    return m


# ---------- lamps ----------
def bubble(m, r, loc, rot=(0, 0, 0), **kw):
    """Glass ball with a chrome collar at its lower pole."""
    with m.at(loc, rot):
        m.ball(r, n=18, rings=10, mat="shade", jitter=0, **kw)
        m.lathe([(0, -r - 0.012), (r * 0.36, -r - 0.012), (r * 0.42, -r), (r * 0.42, -r * 0.89), (0, -r * 0.89)], n=16, mat=CHROME)


def floor_lamp_a():
    """Three amber bubbles branching from a chrome stem."""
    m = model("floor_lamp_a")
    m.lathe([(0, 0), (0.17, 0), (0.18, 0.01), (0.175, 0.028), (0.1, 0.04), (0.03, 0.055), (0.014, 0.09), (0.014, 1.38), (0, 1.38)], n=28, mat=CHROME)
    bubble(m, 0.13, (0, 0, 1.51))
    for a, z, r, q in ((200, 1.0, 0.11, 0.2), (-20, 0.72, 0.1, 0.18)):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        m.tube(fillet([(0, 0, z - 0.06), (q * c, q * s, z - 0.06), (q * c, q * s, z + 0.02)], 0.06), 0.009, mat=CHROME)
        bubble(m, r, (q * c, q * s, z + 0.03 + r))
        m.cyl(0.021, 0.04, (0, 0, z - 0.06), n=12, mat=CHROME)
    m.anchor("light_anchor", (0, 0, 1.51))
    return m


def floor_lamp_b():
    """Giant lacquered mushroom with a glowing ring under the cap."""
    m = model("floor_lamp_b")
    m.lathe([(0, 0), (0.2, 0), (0.21, 0.012), (0.2, 0.03), (0.13, 0.06), (0.075, 0.14), (0.055, 0.35), (0.05, 0.7), (0.06, 1.0), (0.09, 1.16), (0, 1.16)], n=30, mat=LACQUER)
    ring(m, 0.214, 0.012, 0, 0.012, CHROME, n=30)
    m.lathe([(0, 1.13), (0.1, 1.13), (0.17, 1.15), (0.2, 1.19), (0.2, 1.26), (0, 1.26)], n=28, mat="shade", jitter=0)
    ring(m, 0.285, 0.012, 1.187, 1.203, CHROME, n=36)
    dome(m, 0.28, 0.2, (0, 0, 1.2), mat=LACQUER, n=36)
    m.anchor("light_anchor", (0, 0, 1.14))
    return m


def desk_lamp_a():
    """Small mushroom lamp: opal amber cap on a lacquered bulb foot."""
    m = model("desk_lamp_a", ("desk",))
    m.lathe([(0, 0), (0.07, 0), (0.078, 0.008), (0.08, 0.03), (0.07, 0.07), (0.045, 0.11), (0.034, 0.16), (0.04, 0.2), (0, 0.2)], n=24, mat=LACQUER)
    m.lathe([(0, 0.19), (0.05, 0.188), (0.115, 0.19), (0.132, 0.2), (0.134, 0.215), (0.12, 0.26), (0.085, 0.3), (0.04, 0.32), (0, 0.325)], n=26, mat="shade", jitter=0)
    ring(m, 0.05, 0.012, 0.178, 0.19, CHROME, n=20)
    m.cyl(0.009, 0.014, (0, 0, 0.33), n=10, mat=CHROME)
    m.cyl(0.008, 0.012, (0, -0.079, 0.03), AXIS["y"], n=10, mat=CHROME)
    m.anchor("light_anchor", (0, 0, 0.24))
    return m


def desk_lamp_b():
    """Lacquered eyeball held in a chrome hoop."""
    m = model("desk_lamp_b", ("desk",))
    m.lathe([(0, 0), (0.08, 0), (0.088, 0.008), (0.08, 0.022), (0.03, 0.03), (0.012, 0.045), (0.011, 0.07), (0, 0.07)], n=24, mat=CHROME)
    c, R = 0.185, 0.088
    m.tube([((R + 0.02) * math.sin(a), 0, c - (R + 0.02) * math.cos(a)) for a in (math.radians(v) for v in range(-90, 91, 15))], 0.006, n=6, mat=CHROME)
    for s in (-1, 1):
        m.cyl(0.013, 0.03, (s * (R + 0.012), 0, c), AXIS["x"], n=12, mat=CHROME)
    with m.at((0, 0, c), (-52, 0, 0)):           # opening looks forward and down
        out = [(R * math.sin(math.radians(a)), R * -math.cos(math.radians(a))) for a in range(180, 39, -14)]
        m.lathe([(0, R * 0.92), *[(q * 0.92, z * 0.92) for q, z in out[1:]], *out[:0:-1], (0, R)], n=24, mat=LACQUER)
        m.ball(0.04, (0, 0, -0.03), n=14, rings=8, mat="bulb", jitter=0)
        ring(m, out[-1][0] + 0.003, 0.008, out[-1][1] - 0.004, out[-1][1] + 0.004, CHROME, n=24)
        m.anchor("light_anchor", (0, 0, -R))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/retro_seventies/retro_seventies.glb": models}
