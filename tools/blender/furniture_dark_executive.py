"""Furniture style "dark executive": near-black ebony with raised panels and
mouldings, dark bronze hardware, tufted oxblood leather.

13 pieces, two designs (a, b) each: `a` is the classic club library look, `b`
the art deco one (reeded drums, stepped sides, bronze bands). Blender space,
metres, front = -Y, origin at the floor centre (desk lamps: centre of the
underside). The app recolours primary (ebony), secondary (bronze), accent
(leather). Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, FACE, PLAN, SEAT, TOP, bar, book_row, book_stack, circle,
                                       desk_anchors, fillet, pad, piping, ring, round_rect, shell, spline, surfaces, turned)
from kit import Model, mat
from mathutils import Vector

STYLE = "dark_executive"
MATS = {
    "primary": mat("#48291c", "wood", 1.0, rough=0.9, nrm=0.6),
    "secondary": mat("#a87c40", "metal", 1.0, rough=0.75, metal=0.9),
    "accent": mat("#641719", "leather", 0.5, rough=0.85),
    "shade": mat("#f0dcb8", "fabric", 0.25, emit="#ffbf78", emit_strength=0.9),
    "banker": mat("#0f6a3e", None, rough=0.2, emit="#1f8a50", emit_strength=0.3),
}
WOOD, BRONZE, HIDE = "primary", "secondary", "accent"
DARK = "#5a5048"        # tint: blackened bronze


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- joinery ----------
# Local frames of the four sides of a case: x to the right, y up, z outwards.
SIDES = {"front": (90, 0, 0), "back": turned((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
         "right": turned((0, 1, 0), (0, 0, 1), (1, 0, 0)), "left": turned((0, -1, 0), (0, 0, 1), (-1, 0, 0))}


def moulded(m, w, d, prof, loc=(0, 0, 0), rot=(0, 0, 0), c=0.004, mat=WOOD, **kw):
    """Rectangular solid with a moulded side: prof = [(outset, z), ...] upwards;
    c chamfers the four upright corners (0 = plain mitres)."""
    V, F, n = [], [], 8 if c else 4
    for o, z in prof:
        x, y = w / 2 + o, d / 2 + o
        V += [(x, -y, z), (x, y, z), (-x, y, z), (-x, -y, z)] if not c else [(x, c - y, z), (x, y - c, z), (x - c, y, z), (c - x, y, z), (-x, y - c, z), (-x, c - y, z), (c - x, -y, z), (x - c, -y, z)]
    for i in range(len(prof) - 1):
        F += [(i * n + k, i * n + (k + 1) % n, i * n + n + (k + 1) % n, i * n + n + k) for k in range(n)]
    F += [tuple(range(n))[::-1], tuple(range(len(V) - n, len(V)))]
    with m.at(loc, rot):
        m.add(V, F, mat, **kw)


def moulded_top(m, w, d, z=TOP, t=0.05, **kw):
    """Table top with an ogee edge; z is the upper face."""
    moulded(m, w, d, [(-0.04, z - t), (-0.034, z - t + 0.007), (-0.014, z - t + 0.015), (-0.005, z - t + 0.024), (-0.006, z - t + 0.028), (0, z - 0.017), (0, z - 0.006), (-0.006, z)], c=0.012, **kw)


def plinth(m, w, d, h, loc=(0, 0, 0)):
    moulded(m, w, d, [(0.018, 0), (0.018, h - 0.022), (0.012, h - 0.012), (0.003, h - 0.005), (-0.002, h)], loc)


def panel(m, w, h, side="front", loc=(0, 0, 0), k=1.0, **kw):
    """Raised and fielded panel on a case side; loc = its centre on the face."""
    moulded(m, w, h, [(0, -0.003), (0, 0.010), (-0.005 * k, 0.014), (-0.012 * k, 0.011), (-0.02 * k, 0.004), (-0.036 * k, 0.004), (-0.056 * k, 0.012), (-0.06 * k, 0.012)], loc, SIDES[side], c=0, jitter=0.08, **kw)


def bail(m, loc, w=0.1, side="front"):
    """Swan-neck drop handle on two rosettes."""
    with m.at(loc, SIDES[side]):
        for s in (-1, 1):
            m.lathe([(0.012, 0), (0.010, 0.005), (0.005, 0.008), (0, 0.018)], (s * w / 2, 0, 0), n=7, mat=BRONZE)
        m.tube([(-w / 2, 0, 0.014), (-w * 0.4, -0.02, 0.018), (-w * 0.2, -0.031, 0.02), (w * 0.2, -0.031, 0.02), (w * 0.4, -0.02, 0.018), (w / 2, 0, 0.014)], 0.0042, n=5, mat=BRONZE)


def knob(m, loc, r=0.013, side="front"):
    m.lathe([(r * 1.2, 0), (r * 1.1, 0.003), (r * 0.5, 0.006), (r * 0.45, 0.014), (r, 0.02), (r * 0.8, 0.028), (0, 0.031)], loc, SIDES[side], n=10, mat=BRONZE)


def studs(m, pts, rot=(0, 0, 0), r=0.0075, **kw):
    """Domed upholstery nails; rot turns their local Z outwards."""
    for p in pts:
        m.lathe([(r, -0.001), (0, r * 0.75)], p, rot, n=7, mat=BRONZE, **kw)


def band(m, r, h, loc, n=12):
    """Bronze collar around a shaft (open inside)."""
    m.lathe([(r * 0.7, -h / 2), (r, -h * 0.28), (r, h * 0.28), (r * 0.7, h / 2)], loc, n=n, mat=BRONZE)


def row(a, b, n):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / (n - 1))[:] for i in range(n)]


def leather_top(m, w, d, y=0.0, z=TOP):
    """Inlaid writing leather with a bronze line around it."""
    pad(m, (w, d, 0.008), (0, y, z), r=0.0025, crown=0, grid=(1, 1), rs=1)
    for s in (-1, 1):
        m.box((w + 0.036, 0.007, 0.004), (0, y + s * (d / 2 + 0.0145), z), mat=BRONZE, r=0)
        m.box((0.007, d + 0.022, 0.004), (s * (w / 2 + 0.0145), y, z), mat=BRONZE, r=0)


def reeds(outline, depth=0.008):
    """Closed outline (counter-clockwise) with one convex reed per edge."""
    out = []
    for i, a in enumerate(outline):
        a, b = Vector(a), Vector(outline[(i + 1) % len(outline)])
        d = b - a
        n = Vector((d.y, -d.x)).normalized()
        out += [a[:], (a + d * 0.2 + n * depth * 0.75)[:], (a + d * 0.5 + n * depth)[:], (a + d * 0.8 + n * depth * 0.75)[:]]
    return out


def even(outline, n):
    """n points at equal distances along a closed 2D outline."""
    P = [Vector(p) for p in outline]
    P.append(P[0])
    L = [0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    out = []
    for k in range(n):
        s = L[-1] * k / n
        i = next(j for j in range(1, len(L)) if L[j] >= s and L[j] > L[j - 1])
        out.append(P[i - 1].lerp(P[i], (s - L[i - 1]) / (L[i] - L[i - 1]))[:])
    return out


def wall(m, outline, z0, z1, mat=WOOD, **kw):
    """Upright wall along a closed outline, open above and below (hide the ends)."""
    n = len(outline)
    V = [(x, y, z) for z in (z0, z1) for x, y in outline]
    m.add(V, [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)], mat, grain=2, **kw)


def drum(m, w, d, r, z0, z1, n, base=0.05, band=0.02, loc=(0, 0, 0)):
    """Reeded pedestal with bronze bands above and below."""
    with m.at(loc):
        o = round_rect(w, d, r, 7)
        m.prism([(x * 0.94, y * 0.96) for x, y in o], base, (0, 0, z0), mat=WOOD, r=0.004)
        m.prism([(x * 1.02, y * 1.012) for x, y in o], band, (0, 0, z0 + base), mat=BRONZE, r=0.004)
        wall(m, reeds(even(o, n)), z0 + base + band - 0.002, z1 - band + 0.002)
        m.prism([(x * 1.02, y * 1.012) for x, y in o], band, (0, 0, z1 - band), mat=BRONZE, r=0.004)


def sunburst(m, R, z, t, n=16, **kw):
    """Round top of radial veneer wedges in alternating shades."""
    m.lathe([(0, z - t), (R - 0.03, z - t), (R - 0.008, z - t + 0.012), (R, z - t * 0.45), (R, z - 0.006), (R - 0.006, z), (R - 0.05, z), (R - 0.05, z - 0.01)], n=48, mat=WOOD)
    ring(m, R - 0.045, 0.008, z - 0.008, z + 0.0012, BRONZE, n=48)
    q = R - 0.052
    for k in range(n):
        with m.at(rot=(0, 0, 360 * k / n)):
            h = math.pi / n
            V = [(0, 0, z)] + [(q * math.cos(a), q * math.sin(a), z) for a in (-h, -h / 3, h / 3, h)]
            m.add(V, [(0, 1, 2, 3, 4)], WOOD, "#ffffff" if k % 2 else "#a8988c", grain=0, jitter=0.02)


# ---------- upholstery ----------
def ride(path):
    """Arc-length walk along a 2D path: f(s) -> (point, normal to the left)."""
    P = [Vector(p) for p in path]
    L = [0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)

    def f(s):
        x = min(max(s, 0), 1) * L[-1]
        i = next((k for k in range(1, len(L)) if L[k] >= x), len(L) - 1)
        d = P[i] - P[i - 1]
        a = P[max(i - 2, 0)], P[min(i + 1, len(P) - 1)]
        t = (a[1] - a[0]).normalized()
        return P[i - 1] + d * ((x - L[i - 1]) / (L[i] - L[i - 1])), Vector((-t.y, t.x))
    return f


def tufted(m, nx, ny, place, h=0.032, r=0.010, mat=HIDE):
    """Diamond (chesterfield) tufting. nx x ny half-diamonds; place(u, v, h) puts a
    point u, v = 0..1 on the body, h metres above it (u x v must point outwards).
    The rim sinks into the body behind it."""
    I, J = 2 * nx, 2 * ny
    V, F = [], []
    for j in range(J + 1):
        for i in range(I + 1):
            odd = i % 2 + j % 2
            if i in (0, I) or j in (0, J):
                z = -0.012
            elif odd == 2:
                z = 0.38 * h                                  # fold between two buttons
            elif odd == 1:
                z = 0.8 * h
            else:
                z = h if (i // 2 + j // 2) % 2 else 0.12 * h    # crest or button
            V.append(tuple(place(i / I, j / J, z)))
    for j in range(J):
        for i in range(I):
            a, b, c, d = j * (I + 1) + i, j * (I + 1) + i + 1, (j + 1) * (I + 1) + i + 1, (j + 1) * (I + 1) + i
            F += [(a, b, c), (a, c, d)] if i % 2 == j % 2 else [(a, b, d), (b, c, d)]
    m.add(V, F, mat)
    for j in range(2, J, 2):
        for i in range(2, I, 2):
            if (i // 2 + j // 2) % 2 == 0:
                p, q = (Vector(place(i / I, j / J, z)) for z in (0.1 * h, 0.12 * h + 0.004))
                rot = [math.degrees(a) for a in (q - p).to_track_quat("Z", "Y").to_euler()]
                m.lathe([(r, 0), (0, 0.0075)], p, rot, n=7, mat=mat)


def round_pad(m, prof, loc=(0, 0, 0), rot=(0, 0, 0), n=22, sy=1.0, mat=HIDE, **kw):
    """Round cushion like Model.lathe, but with a flat texture projection (no star
    in the middle). prof = [(radius, z), ...] upwards, both ends at radius 0."""
    V = [(0, 0, prof[0][1])]
    for r, z in prof[1:-1]:
        V += [(r * math.cos(2 * math.pi * k / n), r * sy * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    V.append((0, 0, prof[-1][1]))
    e = len(V) - 1 - n
    F = [(0, 1 + (k + 1) % n, 1 + k) for k in range(n)] + [(e + k, e + (k + 1) % n, len(V) - 1) for k in range(n)]
    F += [(1 + i * n + k, 1 + i * n + (k + 1) % n, 1 + (i + 1) * n + (k + 1) % n, 1 + (i + 1) * n + k) for i in range(len(prof) - 3) for k in range(n)]
    with m.at(loc, rot):
        m.add(V, F, mat, **kw)


def on_back(path, w, x=0.0, taper=0.0):
    """place() for a back rest: path (y, z) upwards, w wide."""
    f = ride(path)

    def place(u, v, h):
        p, n = f(v)
        return (x + (u - 0.5) * (w - taper * v), p.x + n.x * h, p.y + n.y * h)
    return place


def on_arm(path, length, y, s):
    """place() for the inner side of an arm: path (|x|, z) upwards; s = -1 / 1."""
    f = ride(path)

    def place(u, v, h):
        p, n = f(v)
        return (s * (p.x + n.x * h), y + s * (0.5 - u) * length, p.y + n.y * h)
    return place


def roll(m, r, length, loc, axis="y", n=16):
    m.cyl(r, length, loc, AXIS[axis], n=n, bev=0.014, mat=HIDE)


def bun_foot(m, x, y, h=0.09, r=0.036):
    m.lathe([(0, 0), (r * 0.6, 0), (r * 0.95, h * 0.25), (r, h * 0.45), (r * 0.75, h * 0.72), (r * 0.5, h * 0.8), (r * 0.8, h * 0.88), (r * 0.8, h + 0.004), (0, h + 0.004)], (x, y, 0), n=12, mat=BRONZE)


# ---------- desks ----------
def pedestal(m, x, w, d, h, y=0.0, drawers=(0.13, 0.17, 0.24), outer=1):
    """Panelled drawer pedestal up to z = h; outer = side that shows its panels."""
    plinth(m, w, d, 0.085, (x, y, 0))
    m.box((w, d, h - 0.07), (x, y, 0.07 + (h - 0.07) / 2), mat=WOOD, r=0.004)
    z = h - 0.014
    for q in drawers:
        panel(m, w - 0.05, q, "front", (x, y - d / 2, z - q / 2), k=0.62)
        bail(m, (x, y - d / 2 - 0.012, z - q / 2 + 0.01), 0.1)
        z -= q + 0.013
    side = "right" if outer > 0 else "left"
    for t in (-1, 1):
        panel(m, d / 2 - 0.045, h - 0.13, side, (x + outer * w / 2, y + t * d / 4, 0.085 + (h - 0.085) / 2))
    panel(m, w - 0.06, h - 0.13, "back", (x, y + d / 2, 0.085 + (h - 0.085) / 2))


def desk_a():
    """Classic pedestal desk with fielded panels and an inlaid leather top."""
    m = model("desk_a")
    moulded_top(m, 1.94, 0.94)
    leather_top(m, 1.0, 0.52, -0.12)
    for s in (-1, 1):
        pedestal(m, s * 0.69, 0.44, 0.80, 0.702, outer=s)
    # frieze with a pencil drawer, modesty panel
    m.box((0.96, 0.7, 0.075), (0, 0.03, 0.6655), mat=WOOD, r=0.004)
    panel(m, 0.88, 0.062, "front", (0, -0.32, 0.665), k=0.4)
    for x in (-0.24, 0.24):
        knob(m, (x, -0.331, 0.665), 0.011)
    m.box((0.96, 0.03, 0.5), (0, 0.32, 0.38), mat=WOOD, r=0.003)
    for x in (-0.24, 0.24):
        panel(m, 0.44, 0.42, "back", (x, 0.335, 0.38))
    desk_anchors(m, -0.47, key_z=TOP + 0.004, spots=((-0.74, -0.25), (0.74, -0.25), (-0.74, 0.2), (0.74, 0.2), (-0.62, -0.02), (0.62, -0.02), (0, 0.33)))
    return m


def desk_b():
    """Deco desk: round-ended top on two reeded drums with bronze bands."""
    m = model("desk_b")
    o = round_rect(2.0, 0.92, 0.3, 7)
    m.prism(o, 0.032, (0, 0, TOP - 0.032), mat=WOOD, r=0.008, seg=2)
    m.prism([(x * 0.985, y * 0.965) for x, y in o], 0.012, (0, 0, TOP - 0.0435), mat=BRONZE, r=0.002)
    m.prism([(x * 0.97, y * 0.935) for x, y in o], 0.022, (0, 0, TOP - 0.065), mat=WOOD, r=0.005)
    for s in (-1, 1):
        drum(m, 0.46, 0.76, 0.225, 0, 0.686, 44, loc=(s * 0.70, 0, 0))
    m.box((1.0, 0.024, 0.36), (0, 0.24, 0.5), mat=WOOD, r=0.004)
    for z in (0.35, 0.64):
        m.box((0.97, 0.034, 0.012), (0, 0.24, z), mat=BRONZE, r=0.003)
    # shallow centre drawer
    m.box((0.86, 0.5, 0.062), (0, -0.09, 0.655), mat=WOOD, r=0.006)
    m.box((0.84, 0.014, 0.05), (0, -0.345, 0.655), mat=WOOD, r=0.005)
    m.box((0.2, 0.018, 0.012), (0, -0.358, 0.655), mat=BRONZE, r=0.005)
    # bronze stringing in the top
    q = round_rect(1.86, 0.78, 0.23, 7)
    m.tube([(x, y, TOP - 0.0013) for x, y in q], 0.003, n=4, mat=BRONZE, closed=True)
    desk_anchors(m, -0.46, spots=((-0.76, -0.18), (0.76, -0.18), (-0.76, 0.2), (0.76, 0.2), (-0.46, 0.02), (0.46, 0.02)))
    return m


def column(m, r, z0, z1, loc, n=10):
    """Fluted ebony column with bronze base and capital."""
    with m.at(loc):
        q = [(x * r, y * r) for x, y in circle(1, n)]
        wall(m, reeds(q, r * 0.16), z0 + 0.03, z1 - 0.03)
        for a, b in ((z0, 1), (z1, -1)):
            m.lathe([(r * 1.4, 0), (r * 1.4, 0.012), (r * 1.12, 0.018), (r * 1.2, 0.032), (r * 0.9, 0.037)], (0, 0, a), (0, 0, 0) if b > 0 else (180, 0, 0), n=14, mat=BRONZE)


def desk_lead_a():
    """Grand partner desk: broken front, corner columns, leather top."""
    m = model("desk_lead_a")
    moulded_top(m, 2.5, 1.16, t=0.062)
    leather_top(m, 1.36, 0.68, -0.12)
    h = 0.69
    for s in (-1, 1):
        x = s * 0.86
        pedestal(m, x, 0.52, 0.86, h, drawers=(0.14, 0.17, 0.22), outer=s)
        for y in (-0.46, 0.46):          # columns stand on the corners of a wide base
            m.box((0.12, 0.12, 0.08), (x + s * 0.285, y, 0.04), mat=WOOD, r=0.008)
            column(m, 0.034, 0.08, h, (x + s * 0.285, y, 0))
        m.box((0.58, 0.96, 0.03), (x, 0, 0.673), mat=WOOD, r=0.008, seg=2)
    m.box((1.2, 0.74, 0.08), (0, 0.06, 0.648), mat=WOOD, r=0.004)
    for x in (-0.3, 0.3):
        panel(m, 0.55, 0.066, "front", (x, -0.31, 0.648), k=0.42)
        bail(m, (x, -0.322, 0.658), 0.1)
    # visitor side: broken forward centre with three panels
    m.box((1.2, 0.05, 0.55), (0, 0.4, 0.345), mat=WOOD, r=0.004)
    plinth(m, 1.16, 0.06, 0.085, (0, 0.4, 0))
    for i in (-1, 0, 1):
        panel(m, 0.36, 0.46, "back", (i * 0.385, 0.425, 0.35))
    m.lathe([(0.055, 0), (0.05, 0.006), (0.036, 0.008), (0.03, 0.014), (0, 0.018)], (0, 0.436, 0.36), SIDES["back"], n=20, mat=BRONZE)
    desk_anchors(m, -0.58, back=0.26, key_z=TOP + 0.004, spots=((-0.98, -0.3), (0.98, -0.3), (-0.98, 0.25), (0.98, 0.25), (-0.84, 0.0), (0.84, 0.0), (-0.5, 0.42), (0.5, 0.42)))
    return m


def desk_lead_b():
    """Deco waterfall desk: one thick bent slab with bronze lines and a tufted
    leather front towards the visitor."""
    m = model("desk_lead_b")
    W, D, t = 2.4, 1.05, 0.07
    path = fillet([(-W / 2 + t / 2, 0.03), (-W / 2 + t / 2, TOP - t / 2), (W / 2 - t / 2, TOP - t / 2), (W / 2 - t / 2, 0.03)], 0.2, 9)
    with m.at(rot=turned((0, -1, 0), (1, 0, 0), (0, 0, 1))):      # path in X-Z, width along Y
        shell(m, path, D, t, WOOD, e=0.012, nu=1)
        line = fillet([(-W / 2, 0.03), (-W / 2, TOP), (W / 2, TOP), (W / 2, 0.03)], 0.2 + t / 2, 9)
        for x in (-D / 2 + 0.06, D / 2 - 0.06):
            m.tube([(x, *q) for q in line], 0.004, n=4, mat=BRONZE)
    for s in (-1, 1):
        x = s * (W / 2 - t / 2)
        m.box((t + 0.02, D + 0.02, 0.035), (x, 0, 0.0175), mat=BRONZE, r=0.005)
        # hung drawer case with a bronze reveal
        x = s * 0.86
        m.box((0.46, 0.7, 0.014), (x, -0.08, 0.673), mat=BRONZE, r=0.002)
        m.box((0.48, 0.74, 0.40), (x, -0.08, 0.466), mat=WOOD, r=0.02, seg=2)
        for k in range(3):
            z = 0.59 - 0.124 * k
            m.box((0.44, 0.018, 0.114), (x, -0.456, z), mat=WOOD, r=0.006, jitter=0.1, grain=0)
            m.box((0.44, 0.012, 0.012), (x, -0.468, z + 0.04), mat=BRONZE, r=0.004)
    m.box((2.2, 0.05, 0.5), (0, 0.34, 0.425), mat=WOOD, r=0.006)
    tufted(m, 22, 5, lambda u, v, h: ((0.5 - u) * 2.1, 0.367 + h, 0.2 + v * 0.45), h=0.026)
    for z in (0.19, 0.66):
        m.box((2.12, 0.02, 0.014), (0, 0.373, z), mat=BRONZE, r=0.004)
    pad(m, (0.9, 0.44, 0.008), (0, -0.25, TOP), r=0.0025, crown=0, grid=(1, 1), rs=1)
    desk_anchors(m, -D / 2, back=0.22, key_z=TOP + 0.004, spots=((-0.9, -0.25), (0.9, -0.25), (-0.9, 0.22), (0.9, 0.22), (-0.62, 0.0), (0.62, 0.0), (-0.5, 0.34), (0.5, 0.34)))
    return m


# ---------- chairs ----------
def star_base(m, top, R=0.29):
    """Arched five-star base in bronze with dark hooded castors."""
    for i in range(5):
        with m.at(rot=(0, 0, 90 + 72 * i)):
            m.tube([(0, -0.03, 0.135), (0, -0.12, 0.135), (0, -0.21, 0.105), (0, -R, 0.07)], [0.024, 0.021, 0.017, 0.014], n=8, mat=BRONZE)
            m.cyl(0.021, 0.03, (0, -R, 0.062), n=10, bev=0.008, mat=BRONZE)
            m.cyl(0.027, 0.034, (0, -R - 0.004, 0.027), AXIS["x"], n=12, bev=0.008, mat=BRONZE, col=DARK)
    m.lathe([(0, 0.09), (0.03, 0.09), (0.05, 0.11), (0.05, 0.15), (0.034, 0.17), (0.03, 0.27), (0.02, 0.275), (0.02, top), (0, top)], n=16, mat=BRONZE)


def office_chair_a():
    """High-back tufted executive chair with scrolled ebony arms."""
    m = model("office_chair_a")
    star_base(m, 0.35)
    m.box((0.3, 0.3, 0.03), (0, 0, 0.35), mat=BRONZE, col=DARK, r=0.008)
    pad(m, (0.56, 0.54, 0.1), (0, -0.02, 0.41), r=0.04, crown=0.012, grid=(3, 3))
    piping(m, 0.55, 0.53, (0, -0.02, 0.425), corner=0.05)
    back = spline([(0.255, 0.40), (0.275, 0.55), (0.29, 0.75), (0.325, 0.95), (0.37, 1.12)], 3)
    shell(m, back, 0.54, 0.075, cr=0.09, e=0.03, nu=2)
    face = [(p.x - 0.036, p.y) for p in back if 0.45 < p.y < 1.105]
    tufted(m, 6, 8, on_back(face, 0.485), h=0.026)
    for s in (-1, 1):
        x = s * 0.325
        arm = spline([(s * 0.285, 0.10, 0.372), (x, 0.06, 0.40), (x, -0.06, 0.50), (x, -0.17, 0.60), (x, -0.155, 0.655), (x, -0.05, 0.66), (x, 0.12, 0.655), (s * 0.30, 0.225, 0.655), (s * 0.255, 0.285, 0.655)], 3)
        m.tube([p[:] for p in arm], 0.019, n=8, mat=WOOD)
        pad(m, (0.056, 0.24, 0.03), (x, -0.02, 0.683), r=0.013, crown=0.003, grid=(1, 1))
        m.ball(0.012, (x + s * 0.017, -0.158, 0.628), n=8, rings=4, mat=BRONZE)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def horseshoe(hx, front, r, back, n=7):
    """Plan curve open to the front: (x, y) from the left arm round to the right."""
    return fillet([(-hx, front), (-hx, back), (hx, back), (hx, front)], r, n)


def office_chair_b():
    """Banker's chair: horseshoe rail on turned spindles, nailed leather seat."""
    m = model("office_chair_b")
    star_base(m, 0.38, 0.28)
    seat = fillet([(-0.29, -0.29), (0.29, -0.29), (0.29, 0.25), (-0.29, 0.25)], 0.14, 4, closed=True)
    m.prism(seat, 0.045, (0, 0, 0.372), mat=WOOD, r=0.012, seg=2)
    pad(m, (0.50, 0.46, 0.056), (0, -0.03, 0.432), r=0.025, crown=0.01, grid=(4, 4))
    studs(m, [(-0.21 + 0.07 * k, -0.291, 0.394) for k in range(7)], (90, 0, 0))
    rail = horseshoe(0.325, -0.19, 0.28, 0.30, 6)
    with m.at(rot=PLAN):
        shell(m, rail, 0.032, 0.056, WOOD, e=0.012, nu=1, shift=lambda s: 0.664)
        shell(m, rail[3:-3], 0.15, 0.036, WOOD, e=0.012, nu=1, width=lambda s: 0.03 + 0.14 * math.sin(math.pi * s) ** 0.6, shift=lambda s: 0.672 + 0.07 * math.sin(math.pi * s) ** 0.6)
        shell(m, rail[4:-4], 0.09, 0.05, HIDE, e=0.02, nu=1, cr=0.03, shift=lambda s: 0.752)
    f = ride(rail)
    g = ride(fillet([(-0.265, -0.17), (-0.265, 0.225), (0.265, 0.225), (0.265, -0.17)], 0.14, 4))
    for k in range(9):
        t = 0.035 + 0.93 * k / 8
        a, b = g(t)[0], f(t)[0]
        A, B = Vector((a.x, a.y, 0.41)), Vector((b.x, b.y, 0.652))
        m.tube([A.lerp(B, q)[:] for q in (0, 0.18, 0.3, 0.42, 1)], [0.009, 0.011, 0.016, 0.011, 0.008], n=6, mat=WOOD)
    for s in (-1, 1):
        m.lathe([(0.02, 0), (0.018, 0.004), (0, 0.007)], (s * 0.325, -0.1895, 0.664), (90, 0, 0), n=10, mat=BRONZE)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Upright tufted side chair on tapered ebony legs."""
    m = model("meeting_chair_a")
    m.box((0.50, 0.48, 0.07), (0, 0, 0.375), mat=WOOD, r=0.006)
    pad(m, (0.54, 0.52, 0.085), (0, -0.01, 0.4175), r=0.032, crown=0.012, grid=(3, 3))
    studs(m, row((-0.235, -0.241, 0.366), (0.235, -0.241, 0.366), 11), (90, 0, 0))
    for s in (-1, 1):
        studs(m, row((s * 0.25, -0.2, 0.366), (s * 0.25, 0.2, 0.366), 7), (0, 90 * s, 0))
        m.tube([(s * 0.215, -0.205, 0.35), (s * 0.215, -0.205, 0.30), (s * 0.215, -0.205, 0.045)], [0.024, 0.027, 0.014], n=8, mat=WOOD)
        m.cyl(0.0175, 0.05, (s * 0.215, -0.205, 0.025), n=8, mat=BRONZE)
        m.tube([(s * 0.215, 0.205, 0.38), (s * 0.215, 0.215, 0.2), (s * 0.22, 0.27, 0.0)], [0.026, 0.021, 0.015], n=8, mat=WOOD)
    back = spline([(0.225, 0.40), (0.24, 0.55), (0.265, 0.75), (0.31, 0.96)], 3)
    shell(m, back, 0.5, 0.06, e=0.025, cr=0.05, nu=2)
    tufted(m, 6, 5, on_back([(p.x - 0.029, p.y) for p in back if 0.44 < p.y < 0.955], 0.46), h=0.024)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Medallion chair: oval leather back in an ebony hoop, sabre legs."""
    m = model("meeting_chair_b")
    m.prism(round_rect(0.52, 0.5, 0.14, 4), 0.05, (0, 0, 0.365), mat=WOOD, r=0.008)
    pad(m, (0.49, 0.47, 0.07), (0, 0, 0.425), r=0.034, crown=0.014, grid=(4, 4))
    with m.at((0, 0, 0.41)):
        m.tube([(x, y, 0) for x, y in round_rect(0.512, 0.492, 0.13, 4)], 0.006, n=5, mat=BRONZE, closed=True)
    for s in (-1, 1):
        m.tube(spline([(s * 0.2, -0.2, 0.385), (s * 0.215, -0.225, 0.25), (s * 0.22, -0.23, 0.12), (s * 0.235, -0.27, 0.0)], 2), [0.03, 0.028, 0.024, 0.021, 0.018, 0.016, 0.014], n=8, mat=WOOD)
        m.tube(spline([(s * 0.2, 0.2, 0.385), (s * 0.205, 0.22, 0.25), (s * 0.21, 0.26, 0.12), (s * 0.225, 0.33, 0.0)], 2), [0.03, 0.028, 0.024, 0.021, 0.018, 0.016, 0.014], n=8, mat=WOOD)
        m.tube(spline([(s * 0.17, 0.215, 0.39), (s * 0.15, 0.235, 0.50), (s * 0.12, 0.25, 0.58)], 3), 0.016, n=8, mat=WOOD)
    with m.at((0, 0.285, 0.74), (-11, 0, 0)):
        with m.at(rot=(90, 0, 0)):
            m.tube([(0.225 * math.cos(a), 0.235 * math.sin(a), 0) for a in (2 * math.pi * k / 28 for k in range(28))], 0.018, n=8, mat=WOOD, closed=True)
            round_pad(m, [(0, -0.028), (0.12, -0.024), (0.205, -0.004), (0.205, 0.008), (0.17, 0.026), (0.1, 0.038), (0, 0.042)], n=24, sy=1.05)
            pts = [(0.196 * math.cos(a), 0.206 * math.sin(a), 0.012) for a in (2 * math.pi * k / 24 for k in range(24))]
            studs(m, pts, r=0.007)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_anchors(m, step, y=-0.16):
    for i in (-1, 0, 1):
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (i * step, y, SEAT))


def sofa_a():
    """Chesterfield: deep diamond tufting, rolled arms, nail heads, bronze feet."""
    m = model("sofa_a")
    for x in (-1.02, 0, 1.02):
        for y in (-0.36, 0.34):
            bun_foot(m, x, y)
    m.box((2.2, 0.82, 0.05), (0, 0.0, 0.11), mat=WOOD, r=0.01, seg=2)
    pad(m, (2.0, 0.76, 0.19), (0, 0.0, 0.225), r=0.03, crown=0, grid=(1, 1))
    studs(m, row((-0.92, -0.3805, 0.15), (0.92, -0.3805, 0.15), 22), (90, 0, 0))
    for s in (-1, 1):          # arms: slab, roll, front scroll
        x = s * 1.04
        pad(m, (0.16, 0.86, 0.50), (x, 0, 0.375), r=0.03, crown=0, grid=(1, 1))
        roll(m, 0.092, 0.88, (s * 1.065, 0, 0.60), n=18)
        m.lathe([(0.094, -0.004), (0.094, 0.004), (0.082, 0.01), (0.03, 0.014), (0, 0.014)], (s * 1.065, -0.441, 0.60), (90, 0, 0), n=18, mat=HIDE)
        studs(m, [(s * 1.065 + 0.078 * math.cos(a), -0.449, 0.60 + 0.078 * math.sin(a)) for a in (math.radians(-60 + 30 * k) for k in range(10))], (90, 0, 0))
        for k in (-1, 1):
            studs(m, row((x + k * 0.062, -0.4305, 0.17), (x + k * 0.062, -0.4305, 0.49), 7), (90, 0, 0))
        path = spline([(0.965, 0.42), (0.962, 0.54), (0.985, 0.655), (1.05, 0.695)], 4)
        tufted(m, 8, 3, on_arm(path, 0.68, -0.07, s), h=0.03)
    pad(m, (2.1, 0.17, 0.56), (0, 0.33, 0.41), r=0.03, crown=0, grid=(1, 1))
    roll(m, 0.10, 2.2, (0, 0.355, 0.715), "x", n=18)
    path = spline([(0.25, 0.42), (0.245, 0.60), (0.262, 0.745), (0.335, 0.815)], 4)
    tufted(m, 22, 4, on_back(path, 1.96), h=0.034)
    for i in (-1, 0, 1):
        x = i * 0.628
        pad(m, (0.624, 0.62, 0.15), (x, -0.09, 0.385), r=0.045, crown=0.014, grid=(3, 3))
        piping(m, 0.616, 0.612, (x, -0.09, 0.42), corner=0.045)
    sofa_anchors(m, 0.628)
    return m


SIDE = SIDES["right"]        # prism frame: outline (y, z), extruded along +X


def sofa_b():
    """Deco sofa: three-stepped ebony sides, bronze plinth, channelled back."""
    m = model("sofa_b")
    m.box((2.12, 0.74, 0.07), (0, 0.02, 0.035), mat=BRONZE, r=0.006)
    m.box((1.94, 0.84, 0.18), (0, 0, 0.17), mat=WOOD, r=0.01, seg=2)
    m.box((1.9, 0.012, 0.014), (0, -0.423, 0.2), mat=BRONZE, r=0.004)
    for s in (-1, 1):
        for k, (h, f, r) in enumerate(((0.67, -0.45, 0.24), (0.59, -0.40, 0.22), (0.50, -0.35, 0.2))):
            o = fillet([(0.43, 0.075), (f, 0.075), (f, h), (0.43, h)][::-1], r, 6, closed=False)
            m.prism(o, 0.062, (s * 0.99 + s * 0.062 * k - 0.031, 0, 0), SIDE, mat=WOOD, r=0.012, seg=2)
            if k < 2:              # bronze line on the edge of each step
                q = fillet([(f + 2.2 * r, 0.074), (f - 0.001, 0.074), (f - 0.001, h + 0.001), (0.40, h + 0.001)], r, 6)
                m.tube([(s * 0.99 + s * 0.062 * k, y, z) for y, z in q], 0.004, n=5, mat=BRONZE)
    m.box((1.94, 0.07, 0.72), (0, 0.40, 0.44), mat=WOOD, r=0.02, seg=2)
    m.box((1.9, 0.074, 0.012), (0, 0.40, 0.76), mat=BRONZE, r=0.003)
    for i in (-1, 0, 1):
        x = i * 0.642
        pad(m, (0.636, 0.70, 0.205), (x, -0.075, 0.3575), r=0.05, crown=0.014, grid=(3, 3))
        with m.at((x, 0.29, 0.66), (-10, 0, 0)):
            with m.at(rot=FACE):
                shell(m, [(-0.316, 0), (0.316, 0)], 0.44, 0.15, ribs=5, rib=0.02, per=4, e=0.055, nu=1)
    sofa_anchors(m, 0.642)
    return m


def armchair_a():
    """Tufted wing chair with nail heads on short turned legs."""
    m = model("armchair_a")
    for sx in (-1, 1):
        m.lathe([(0, 0), (0.014, 0), (0.017, 0.03), (0.017, 0.035), (0.03, 0.10), (0.02, 0.12), (0.032, 0.14), (0.032, 0.17), (0, 0.17)], (sx * 0.31, -0.32, 0), n=10, mat=WOOD)
        m.cyl(0.018, 0.028, (sx * 0.31, -0.32, 0.014), n=10, mat=BRONZE)
        m.tube([(sx * 0.29, 0.29, 0.2), (sx * 0.29, 0.31, 0.1), (sx * 0.29, 0.37, 0.0)], [0.028, 0.023, 0.017], n=8, mat=WOOD)
    pad(m, (0.72, 0.70, 0.17), (0, -0.02, 0.235), r=0.025, crown=0, grid=(1, 1))
    studs(m, row((-0.32, -0.3705, 0.168), (0.32, -0.3705, 0.168), 13), (90, 0, 0))
    pad(m, (0.60, 0.62, 0.15), (0, -0.09, 0.385), r=0.045, crown=0.014, grid=(4, 4))
    piping(m, 0.592, 0.612, (0, -0.09, 0.42), corner=0.045)
    wing = [(0.36, 0.17), *spline([(-0.35, 0.17), (-0.36, 0.42), (-0.385, 0.57), (-0.34, 0.64), (-0.22, 0.65), (-0.06, 0.665), (0.02, 0.73), (0.015, 0.90), (0.05, 1.04), (0.17, 1.12), (0.33, 1.13)], 2), (0.42, 1.10)]
    for s in (-1, 1):
        m.prism([p[:] for p in wing][::-1], 0.085, (s * 0.3525 - 0.0425, 0, 0), SIDE, mat=HIDE, r=0.03, seg=2)
        roll(m, 0.052, 0.35, (s * 0.372, -0.215, 0.615), n=14)
        m.lathe([(0.04, 0), (0.03, 0.005), (0, 0.006)], (s * 0.372, -0.389, 0.615), (90, 0, 0), n=12, mat=BRONZE)
    back = spline([(0.25, 0.28), (0.258, 0.45), (0.275, 0.64), (0.31, 0.87), (0.365, 1.13)], 2)
    shell(m, [(p.x + 0.05, p.y) for p in back], 0.66, 0.11, e=0.045, cr=0.05, nu=2)
    tufted(m, 7, 7, on_back([p[:] for p in back if p.y > 0.44][:-1] + [(0.352, 1.095)], 0.61), h=0.03)
    m.anchor("seat_anchor", (0, -0.09, SEAT))
    return m


def armchair_b():
    """Deco tub: three stacked leather rolls around the seat, ebony drum base."""
    m = model("armchair_b")
    plan = lambda q: horseshoe(0.325 + q, -0.27, 0.32, 0.30 + q, 7)
    o = [(x, y) for x, y in fillet([(-0.38, -0.31), (0.38, -0.31), (0.38, 0.36), (-0.38, 0.36)], 0.3, 6, closed=True)]
    m.prism([(x * 0.9, y * 0.9) for x, y in o], 0.05, (0, 0, 0.0), mat=BRONZE, r=0.005)
    m.prism(o, 0.13, (0, 0, 0.05), mat=WOOD, r=0.012, seg=2)
    m.prism([(x * 1.01, y * 1.01) for x, y in o], 0.012, (0, 0, 0.1), mat=BRONZE, r=0.003)
    for z, r, q, f in ((0.255, 0.088, 0.0, 0.05), (0.405, 0.086, 0.004, 0.02), (0.555, 0.09, 0.008, 0.0)):
        pts = plan(q)
        pts[0], pts[-1] = (pts[0][0], pts[0][1] - f), (pts[-1][0], pts[-1][1] - f)
        m.tube([(x, y, z + max(0, y + 0.05) * (0.12 if z > 0.5 else 0.03)) for x, y in pts], r, n=12, mat=HIDE, cap=False)
        for x, y in (pts[0], pts[-1]):        # domed roll ends with a bronze button
            m.lathe([(r, 0), (r * 0.94, r * 0.3), (r * 0.7, r * 0.55), (r * 0.25, r * 0.66), (0, r * 0.66)], (x, y, z), (90, 0, 0), n=12, mat=HIDE)
            m.lathe([(0.018, 0), (0.014, 0.005), (0, 0.007)], (x, y - r * 0.655, z), (90, 0, 0), n=10, mat=BRONZE)
    m.box((0.5, 0.5, 0.16), (0, -0.04, 0.24), mat=HIDE, r=0.02)
    pad(m, (0.50, 0.60, 0.15), (0, -0.07, 0.385), r=0.055, crown=0.016, grid=(4, 4))
    m.anchor("seat_anchor", (0, -0.09, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Boat-shaped conference table on two panelled plinths."""
    m = model("meeting_table_a")
    L, n = 3.0, 14
    edge = lambda k, w: (L / 2 * w - L * w * k / n, (0.50 + 0.15 * (1 - (2 * k / n - 1) ** 2)) - (1 - w) * 0.9)
    hull = lambda w: [edge(k, w) for k in range(n + 1)] + [(-x, -y) for x, y in (edge(k, w) for k in range(n + 1))]
    m.prism(hull(1), 0.03, (0, 0, TOP - 0.03), mat=WOOD, r=0.008, seg=2)
    m.prism(hull(0.985), 0.012, (0, 0, TOP - 0.041), mat=BRONZE, r=0.002)
    m.prism(hull(0.965), 0.028, (0, 0, TOP - 0.068), mat=WOOD, r=0.01, seg=2)
    m.tube([(x, y, TOP - 0.0012) for x, y in hull(0.93)], 0.0035, n=4, mat=BRONZE, closed=True)
    pad(m, (1.5, 0.34, 0.008), (0, 0, TOP), r=0.0025, crown=0, grid=(1, 1), rs=1)      # leather runner
    for s in (-1, 1):
        x = s * 0.78
        plinth(m, 0.52, 0.70, 0.09, (x, 0, 0))
        m.box((0.46, 0.64, 0.60), (x, 0, 0.385), mat=WOOD, r=0.004)
        for side, dx, dy, w in (("right", 0.23, 0, 0.54), ("left", -0.23, 0, 0.54), ("front", 0, -0.32, 0.36), ("back", 0, 0.32, 0.36)):
            panel(m, w, 0.5, side, (x + dx, dy, 0.375))
        moulded(m, 0.46, 0.64, [(0, 0.645), (0.015, 0.655), (0.035, 0.67), (0.06, 0.683)], (x, 0, 0))
        for a in (-1, 1):
            for b in (-1, 1):
                m.box((0.03, 0.03, 0.09), (x + a * 0.262, b * 0.352, 0.045), mat=BRONZE, r=0.004)
    m.box((1.1, 0.06, 0.12), (0, 0, 0.3), mat=WOOD, r=0.01, seg=2)
    chairs = [(x, s * 0.9) for s in (-1, 1) for x in (-0.85, 0, 0.85)] + [(-1.76, 0), (1.76, 0)]
    for i, (x, y) in enumerate(chairs):
        d = (0, -y) if abs(y) > 0.1 else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(d[0], -d[1])))
    surfaces(m, [(x, y, TOP) for y in (-0.4, 0.4) for x in (-0.85, 0, 0.85)] + [(x, 0, TOP) for x in (-1.22, 1.22)] + [(x, 0, TOP + 0.004) for x in (-0.5, 0, 0.5)])
    return m


def meeting_table_b():
    """Round sunburst-veneer table on a reeded trumpet pedestal."""
    m = model("meeting_table_b")
    sunburst(m, 0.86, TOP, 0.05)
    m.lathe([(0, 0), (0.44, 0), (0.445, 0.01), (0.44, 0.022), (0.36, 0.028), (0, 0.03)], n=36, mat=BRONZE)
    m.lathe([(0, 0.028), (0.36, 0.028), (0.36, 0.06), (0.345, 0.075), (0.25, 0.08), (0, 0.08)], n=36, mat=WOOD)
    # reeded trumpet: rings of a scalloped outline
    prof, n = [(0.24, 0.078), (0.2, 0.13), (0.165, 0.24), (0.15, 0.36), (0.16, 0.48), (0.2, 0.59), (0.29, 0.672)], 24
    V, k4 = [], n * 4
    for r, z in prof:
        V += [(x, y, z) for x, y in reeds([(x * r, y * r) for x, y in circle(1, n)], r * 0.05)]
    F = [(i * k4 + k, i * k4 + (k + 1) % k4, (i + 1) * k4 + (k + 1) % k4, (i + 1) * k4 + k) for i in range(len(prof) - 1) for k in range(k4)]
    m.add(V, F, WOOD, grain=2)
    m.lathe([(0, 0.668), (0.32, 0.668), (0.33, 0.676), (0.33, 0.70), (0, 0.70)], n=32, mat=BRONZE)
    ring(m, 0.168, 0.02, 0.345, 0.375, BRONZE, n=32)
    for k in range(6):
        a = math.radians(-90 + 60 * k)
        m.anchor(f"chair_{k + 1}", (1.08 * math.cos(a), 1.08 * math.sin(a), 0), yaw=180 + 60 * k if k < 3 else 60 * k - 180)
        m.anchor(f"surface_{k + 1}", (0.56 * math.cos(a), 0.56 * math.sin(a), TOP))
    m.anchor("surface_7", (0, 0, TOP))
    return m


def turned_leg(m, x, y, z0, z1, r=0.03):
    """Turned ebony leg with bronze collars."""
    h = z1 - z0
    p = [(0.55, 0), (0.6, 0.06), (0.5, 0.1), (0.95, 0.2), (1, 0.4), (0.8, 0.66), (0.5, 0.78), (0.9, 0.82), (0.9, 1)]
    m.lathe([(0, z0)] + [(r * a, z0 + h * b) for a, b in p] + [(0, z1)], (x, y, 0), n=12, mat=WOOD)
    band(m, r * 0.74, h * 0.06, (x, y, z0 + h * 0.08), 10)
    band(m, r * 0.72, h * 0.05, (x, y, z0 + h * 0.785), 10)


def coffee_table_a():
    """Low library table: moulded leather top, turned legs, open shelf."""
    m = model("coffee_table_a")
    z = 0.42
    moulded_top(m, 1.25, 0.70, z, 0.045)
    leather_top(m, 0.98, 0.43, z=z)
    m.box((1.12, 0.57, 0.07), (0, 0, z - 0.078), mat=WOOD, r=0.004)
    for s in (-1, 1):
        for x in (-0.27, 0.27):
            panel(m, 0.5, 0.054, "front" if s < 0 else "back", (x, s * 0.285, z - 0.079), k=0.32)
            knob(m, (x, s * 0.296, z - 0.079), 0.009, side="front" if s < 0 else "back")
    for sx in (-1, 1):
        for sy in (-1, 1):
            turned_leg(m, sx * 0.52, sy * 0.245, 0.14, z - 0.11, 0.032)
            m.box((0.066, 0.066, 0.034), (sx * 0.52, sy * 0.245, 0.117), mat=WOOD, r=0.004)
            bun_foot(m, sx * 0.52, sy * 0.245, 0.1, 0.03)
    m.box((1.08, 0.53, 0.024), (0, 0, 0.118), mat=WOOD, r=0.006, seg=2)
    book_stack(m, -0.24, -0.1, 0.13, 3, 0.26, 0.19)
    surfaces(m, [(x, y, z + 0.004) for x, y in ((-0.36, -0.1), (0.34, 0.1), (0, 0.1), (0.05, -0.14), (-0.3, 0.14))])
    return m


def coffee_table_b():
    """Reeded drum table with a sunburst top."""
    m = model("coffee_table_b")
    z = 0.4
    sunburst(m, 0.47, z, 0.04, 12)
    m.cyl(0.36, 0.045, (0, 0, 0.0225), n=32, mat=WOOD)
    ring(m, 0.41, 0.06, 0.045, 0.07, BRONZE, n=36)
    wall(m, reeds([(x * 0.395, y * 0.395) for x, y in circle(1, 36)], 0.012), 0.068, 0.335)
    ring(m, 0.41, 0.06, 0.333, 0.361, BRONZE, n=36)
    surfaces(m, [(-0.2, -0.1, z), (0.2, 0.08, z), (0.02, -0.26, z), (-0.05, 0.24, z), (0, 0, z)])
    return m


def side_table_a():
    """Tripod wine table with sabre legs and a bronze gallery."""
    m = model("side_table_a")
    z = 0.58
    m.lathe([(0, z - 0.024), (0.2, z - 0.024), (0.235, z - 0.014), (0.24, z - 0.004), (0.236, z), (0, z)], n=32, mat=WOOD)
    ring(m, 0.232, 0.006, z + 0.022, z + 0.03, BRONZE, n=32)
    for k in range(12):
        a = math.pi / 6 * k
        m.rod((0.229 * math.cos(a), 0.229 * math.sin(a), z - 0.002), (0.229 * math.cos(a), 0.229 * math.sin(a), z + 0.024), 0.0035, n=5, mat=BRONZE)
    m.lathe([(0, 0.13), (0.022, 0.13), (0.034, 0.15), (0.034, 0.2), (0.022, 0.225), (0.03, 0.26), (0.036, 0.31), (0.024, 0.38), (0.017, 0.47), (0.026, 0.5), (0.018, 0.515), (0.05, 0.545), (0.09, 0.556), (0, 0.557)], n=16, mat=WOOD)
    for h, r in ((0.225, 0.03), (0.49, 0.028)):
        m.cyl(r, 0.014, (0, 0, h), n=16, bev=0.004, mat=BRONZE)
    for k in range(3):
        with m.at(rot=(0, 0, 120 * k)):
            m.tube(spline([(0, -0.02, 0.18), (0, -0.09, 0.185), (0, -0.16, 0.12), (0, -0.205, 0.045), (0, -0.25, 0.02)], 3), [0.02] * 5 + [0.018, 0.017, 0.016, 0.015, 0.014, 0.013, 0.013, 0.013], n=8, mat=WOOD)
            m.ball(0.02, (0, -0.255, 0.02), n=10, rings=6, mat=BRONZE)
    m.ball(0.02, (0, 0, 0.12), n=10, rings=6, mat=BRONZE)
    surfaces(m, [(0, 0, z), (-0.09, -0.08, z), (0.1, 0.07, z)])
    return m


def side_table_b():
    """Square lamp cabinet with a panelled door, drawer and bronze feet."""
    m = model("side_table_b")
    z = 0.58
    moulded_top(m, 0.50, 0.46, z, 0.036)
    m.box((0.42, 0.38, 0.45), (0, 0, 0.32), mat=WOOD, r=0.006)
    moulded(m, 0.42, 0.38, [(0.004, 0.09), (0.014, 0.096), (0.014, 0.118), (0.003, 0.128)])
    panel(m, 0.36, 0.1, "front", (0, -0.19, 0.478), k=0.5)
    bail(m, (0, -0.202, 0.488), 0.08)
    panel(m, 0.36, 0.27, "front", (0, -0.19, 0.28))
    knob(m, (0.158, -0.198, 0.29), 0.01)
    for s, side in ((1, "right"), (-1, "left")):
        panel(m, 0.32, 0.38, side, (s * 0.21, 0, 0.335))
        for y in (-0.15, 0.15):
            bun_foot(m, s * 0.17, y, 0.09, 0.03)
    surfaces(m, [(0, 0, z), (-0.13, -0.1, z), (0.13, 0.1, z)])
    return m


# ---------- storage ----------
def casket(m, loc, w=0.26, col="#6b2a24"):
    """Small leather box with metal corners."""
    with m.at(loc):
        m.box((w, 0.18, 0.1), (0, 0, 0.05), mat="paint", col=col, r=0.005)
        m.box((w + 0.008, 0.188, 0.045), (0, 0, 0.122), mat="paint", col=col, r=0.012, seg=2)
        m.box((0.03, 0.006, 0.035), (0, -0.095, 0.1), mat=BRONZE, r=0.002)
        for s in (-1, 1):
            m.box((0.014, 0.192, 0.148), (s * w * 0.34, 0, 0.073), mat=BRONZE, r=0.002)


def urn(m, loc, h=0.24, col="#1f4033", mat="paint"):
    p = [(0.2, 0), (0.22, 0.04), (0.1, 0.1), (0.12, 0.16), (0.3, 0.36), (0.36, 0.58), (0.28, 0.78), (0.16, 0.86), (0.2, 0.96), (0.17, 1), (0, 0.98)]
    m.lathe([(0, 0)] + [(r * h, z * h) for r, z in p], loc, n=14, mat=mat, col=col)


def bookshelf_a():
    """Library bookcase: cornice, columns, panelled cupboards, full of books."""
    m = model("bookshelf_a")
    W, H, D, D2 = 1.5, 2.16, 0.42, 0.32
    y0 = D / 2 - D2 / 2
    plinth(m, W, D, 0.1)
    m.box((W, D, 0.60), (0, 0, 0.39), mat=WOOD, r=0.004)
    moulded(m, W, D, [(0, 0.67), (0.01, 0.682), (0.012, 0.70), (0.022, 0.71), (0.022, 0.722), (0.016, 0.73)])
    for i in range(3):
        x = (i - 1) * 0.485
        panel(m, 0.455, 0.53, "front", (x, -D / 2, 0.385))
        knob(m, (x + (0.2 if i == 0 else -0.2), -D / 2 - 0.009, 0.42), 0.012)
    for s, side in ((1, "right"), (-1, "left")):
        panel(m, 0.36, 0.53, side, (s * W / 2, 0, 0.385))
    # upper case
    f = y0 - D2 / 2
    for x in (-W / 2 + 0.03, 0, W / 2 - 0.03):
        m.box((0.05 if x else 0.036, D2, H - 0.80), (x, y0, 0.73 + (H - 0.80) / 2), mat=WOOD, r=0.004, grain=2)
        column(m, 0.019, 0.73, H - 0.07, (x, f - 0.012, 0), n=8)
    m.box((W - 0.04, 0.014, H - 0.8), (0, D / 2 - 0.009, 0.73 + (H - 0.8) / 2), mat=WOOD, r=0, grain=2)
    m.box((W, D2, 0.06), (0, y0, H - 0.05), mat=WOOD, r=0.003)
    moulded(m, W, D2 + 0.02, [(0, H - 0.075), (0.008, H - 0.07), (0.008, H - 0.045), (0.02, H - 0.035), (0.045, H - 0.005), (0.052, H), (0.052, H + 0.014), (0.046, H + 0.02)], (0, y0 - 0.01, 0))
    m.box((W + 0.02, 0.008, 0.012), (0, f - 0.03, H - 0.057), mat=BRONZE, r=0.003)
    z0 = 0.73
    levels = [z0, 1.075, 1.41, 1.735]
    for z in levels[1:]:
        for x in (-0.366, 0.366):
            m.box((0.69, D2 - 0.03, 0.022), (x, y0 + 0.01, z - 0.011), mat=WOOD, r=0.004, grain=0)
    y, dp = f + 0.03, 0.23
    L, R = (-0.688, -0.03), (0.03, 0.688)
    book_row(m, *L, y, levels[0], 0.31, dp)
    book_row(m, R[0], 0.36, y, levels[0], 0.31, dp)
    casket(m, (0.54, y + 0.1, levels[0]))
    book_row(m, L[0], -0.36, y, levels[1], 0.3, dp, lean=False)
    top = book_stack(m, -0.21, y, levels[1], 3)
    urn(m, (-0.21, y + 0.08, top), 0.15, "#b08a4a")
    book_row(m, *R, y, levels[1], 0.3, dp)
    book_row(m, *L, y, levels[2], 0.285, dp, lean=False)
    urn(m, (0.13, y + 0.1, levels[2]), 0.25)
    book_row(m, 0.25, R[1], y, levels[2], 0.285, dp)
    book_row(m, L[0], -0.28, y, levels[3], 0.27, dp)
    bust(m, (-0.14, y + 0.1, levels[3]))
    book_row(m, R[0], 0.42, y, levels[3], 0.27, dp)
    book_stack(m, 0.56, y, levels[3], 4)
    surfaces(m, [(x, y0, H + 0.02) for x in (-0.5, 0, 0.5)])
    return m


def bust(m, loc):
    """Abstract marble head on a small block."""
    with m.at(loc):
        m.box((0.1, 0.1, 0.05), (0, 0, 0.025), mat="paint", col="#2a2522", r=0.004)
        m.lathe([(0, 0.05), (0.05, 0.05), (0.065, 0.075), (0.03, 0.1), (0.024, 0.13), (0.04, 0.155), (0.046, 0.19), (0.036, 0.225), (0, 0.24)], n=12, mat="paint", col="#e2d9c8")


def bookshelf_b():
    """Arched bronze etagere with ebony shelves, mostly free."""
    m = model("bookshelf_b")
    X, Y, H = 0.58, 0.15, 2.0
    levels = [0.14, 0.56, 0.98, 1.40]
    for y in (-Y, Y):
        arch = [(-X, 0.02), *((-X * math.cos(math.pi * k / 16), 1.44 + (H - 1.44) * math.sin(math.pi * k / 16)) for k in range(17)), (X, 0.02)]
        m.tube([(x, y, z) for x, z in arch], 0.014, n=8, mat=BRONZE)
        for s in (-1, 1):
            m.ball(0.022, (s * X, y, 0.022), n=8, rings=6, mat=BRONZE)
    for z in levels:
        m.box((2 * X + 0.05, 2 * Y + 0.05, 0.03), (0, 0, z - 0.015), mat=WOOD, r=0.006, seg=2, jitter=0.08)
        m.box((2 * X + 0.056, 2 * Y + 0.056, 0.008), (0, 0, z - 0.015), mat=BRONZE, r=0.002)
    for s in (-1, 1):          # collars, crossed side braces
        for z in levels:
            for y in (-Y, Y):
                band(m, 0.021, 0.014, (s * X, y, z + 0.007), 10)
        for z0, z1 in zip(levels, levels[1:]):
            for t in (-1, 1):
                m.tube([(s * (X + 0.002 * t), -t * Y, z0), (s * (X + 0.002 * t), t * Y, z1 - 0.03)], 0.005, n=5, mat=BRONZE)
    for y, k in ((Y, 0), (Y, 1)):  # fan in the arch at the back
        for a in (45, 90, 135) if k else ():
            c, q = math.cos(math.radians(a)), math.sin(math.radians(a))
            m.tube([(0.1 * c, y, 1.44 + 0.1 * q), (X * c, y, 1.44 + (H - 1.44) * q)], 0.006, n=6, mat=BRONZE)
    m.tube([(0.1 * math.cos(a), Y, 1.44 + 0.1 * math.sin(a)) for a in (math.pi * k / 8 for k in range(9))], 0.006, n=6, mat=BRONZE)
    m.tube([(-X, Y, 1.44), (X, Y, 1.44)], 0.008, n=6, mat=BRONZE)
    book_row(m, -0.54, -0.16, -0.11, levels[1], 0.31, 0.22)
    casket(m, (0.32, 0, levels[0]), 0.32, "#1f4033")
    top = book_stack(m, 0.3, -0.1, levels[2], 3)
    urn(m, (0.3, -0.01, top), 0.17, "#6b1f22")
    free = [(-0.36, 0), (0.0, 0), (0.1, 1), (0.42, 1), (-0.4, 2), (-0.05, 2), (-0.36, 3), (0, 3), (0.36, 3)]
    surfaces(m, [(x, 0, levels[i]) for x, i in free])
    return m


def cabinet_a():
    """Panelled credenza with four doors, corner columns and a moulded top."""
    m = model("cabinet_a")
    W, D, H = 1.8, 0.48, 0.86
    moulded_top(m, W + 0.06, D + 0.06, H, 0.045)
    plinth(m, W, D, 0.1)
    m.box((W, D, H - 0.13), (0, 0, 0.09 + (H - 0.13) / 2), mat=WOOD, r=0.004)
    for x in (-0.88, -0.44, 0, 0.44, 0.88):
        m.box((0.05, 0.03, 0.03), (x, -D / 2 - 0.005, 0.115), mat=WOOD, r=0.004)
        column(m, 0.016, 0.128, H - 0.05, (x, -D / 2 - 0.004, 0), n=8)
    for i in range(4):
        x = -0.66 + 0.44 * i
        panel(m, 0.375, 0.12, "front", (x, -D / 2, 0.735), k=0.5)
        bail(m, (x, -D / 2 - 0.012, 0.745), 0.09)
        panel(m, 0.375, 0.52, "front", (x, -D / 2, 0.40))
        s = 1 if i % 2 == 0 else -1
        m.lathe([(0.012, 0), (0.01, 0.004), (0, 0.006)], (x + s * 0.165, -D / 2 - 0.009, 0.44), SIDES["front"], n=8, mat=BRONZE)
        knob(m, (x + s * 0.165, -D / 2 - 0.010, 0.42), 0.011)
    for s, side in ((1, "right"), (-1, "left")):
        panel(m, 0.40, 0.66, side, (s * W / 2, 0, 0.455))
    surfaces(m, [(x, 0, H) for x in (-0.68, -0.34, 0, 0.34, 0.68)])
    return m


def cabinet_b():
    """Deco bar cabinet: diamond marquetry doors and a large bronze roundel."""
    m = model("cabinet_b")
    W, D, z0, H = 1.04, 0.46, 0.30, 1.32
    o = round_rect(W, D, 0.07, 4)
    m.prism(o, H - z0 - 0.05, (0, 0, z0), mat=WOOD, r=0.006)
    m.prism([(x * 1.012, y * 1.02) for x, y in o], 0.014, (0, 0, H - 0.05), mat=BRONZE, r=0.003)
    m.prism([(x * 1.03, y * 1.05) for x, y in o], 0.036, (0, 0, H - 0.036), mat=WOOD, r=0.01, seg=2)
    m.prism([(x * 1.012, y * 1.02) for x, y in o], 0.02, (0, 0, z0 - 0.008), mat=BRONZE, r=0.004)
    f, zc, h = -D / 2, (z0 + H - 0.05) / 2 + 0.004, H - z0 - 0.09
    for s in (-1, 1):          # doors: four book-matched triangles each quarter
        x0, w = s * 0.225, 0.438
        with m.at((x0, f, zc), SIDES["front"]):
            m.box((w, h, 0.016), (0, 0, 0.004), mat=WOOD, r=0.004)
            for q in (-1, 1):
                a, b, c = (-w / 2 + 0.008, q * h / 4), (0, q * h / 4 + h / 4 - 0.006), (w / 2 - 0.008, q * h / 4)
                d = (0, q * h / 4 - h / 4 + 0.006)
                for tri, tint in (((a, d, c), "#ffffff"), ((a, c, b), "#9c8878")):
                    m.add([(x, y, 0.0135) for x, y in tri], [(0, 1, 2)], WOOD, tint, grain=0 if tint == "#ffffff" else 1, jitter=0.02)
                for p, r in ((a, b), (b, c), (c, d), (d, a)):
                    bar(m, (*p, 0.0135), (*r, 0.0135), 0.006, 0.005, BRONZE, r=0)
    with m.at((0, f, zc), SIDES["front"]):       # split roundel = handles
        for s in (-1, 1):
            arc = [(s * 0.004, -0.115)] + [(s * (0.004 + 0.111 * math.cos(a)), 0.115 * math.sin(a)) for a in (math.radians(-80 + 20 * k) for k in range(9))] + [(s * 0.004, 0.115)]
            m.prism(arc, 0.014, (0, 0, 0.012), mat=BRONZE, r=0.004)
            m.tube([(s * 0.03, -0.05, 0.024), (s * 0.03, -0.045, 0.042), (s * 0.03, 0.045, 0.042), (s * 0.03, 0.05, 0.024)], 0.007, n=6, mat=BRONZE, col=DARK)
    for sx in (-1, 1):         # sabre legs
        for sy in (-1, 1):
            m.tube(spline([(sx * 0.42, sy * 0.15, z0 + 0.002), (sx * 0.43, sy * 0.165, 0.17), (sx * 0.47, sy * 0.2, 0.01)], 3), [0.03, 0.028, 0.025, 0.022, 0.019, 0.016, 0.014], n=8, mat=WOOD)
            m.cyl(0.0175, 0.04, (sx * 0.466, sy * 0.197, 0.02), n=8, mat=BRONZE)
        m.box((0.02, 0.34, 0.016), (sx * 0.428, 0, 0.17), mat=BRONZE, r=0.003)
    m.box((0.85, 0.02, 0.016), (0, 0, 0.17), mat=BRONZE, r=0.003)
    surfaces(m, [(-0.34, 0, H), (0, 0, H), (0.34, 0, H)])
    return m


# ---------- lamps ----------
def pleated(m, z0, z1, r0, r1, n=30, loc=(0, 0, 0)):
    """Pleated silk shade with bronze rims."""
    with m.at(loc):
        V = []
        for r, z in ((r0, z0), (r1, z1), (r1 - 0.008, z1), (r0 - 0.008, z0)):
            V += [(r * (1 - 0.035 * (k % 2)) * math.cos(math.pi * k / n), r * (1 - 0.035 * (k % 2)) * math.sin(math.pi * k / n), z) for k in range(2 * n)]
        q = 2 * n
        m.add(V, [(i * q + k, i * q + (k + 1) % q, (i + 1) * q + (k + 1) % q, (i + 1) * q + k) for i in range(3) for k in range(q)], "shade", jitter=0)
        ring(m, r0 + 0.004, 0.014, z0 - 0.006, z0 + 0.008, BRONZE, n=32)
        ring(m, r1 + 0.004, 0.014, z1 - 0.008, z1 + 0.006, BRONZE, n=32)


def spider(m, z, r, loc=(0, 0, 0)):
    """Three wires that carry a shade."""
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.5
        m.tube([(loc[0], loc[1], z), (loc[0] + r * math.cos(a), loc[1] + r * math.sin(a), z)], 0.003, n=5, mat=BRONZE)


def floor_lamp_a():
    """Turned ebony column on a stepped square base, pleated shade."""
    m = model("floor_lamp_a")
    moulded(m, 0.3, 0.3, [(0, 0), (0, 0.03), (-0.01, 0.036), (-0.03, 0.04), (-0.03, 0.062), (-0.045, 0.072), (-0.075, 0.08)])
    for a in (-1, 1):
        for b in (-1, 1):
            m.ball(0.018, (a * 0.13, b * 0.13, 0.012), n=8, rings=4, mat=BRONZE)
    p = [(0.05, 0.078), (0.055, 0.1), (0.03, 0.12), (0.042, 0.16), (0.05, 0.24), (0.034, 0.36), (0.024, 0.4)]
    m.lathe([(0, 0.078), *p, (0, 0.4)], n=18, mat=WOOD)
    column(m, 0.022, 0.4, 1.08, (0, 0, 0), n=10)
    m.lathe([(0, 1.08), (0.022, 1.08), (0.04, 1.12), (0.05, 1.18), (0.03, 1.23), (0.02, 1.25), (0, 1.25)], n=16, mat=WOOD)
    m.cyl(0.008, 0.36, (0, 0, 1.42), n=8, mat=BRONZE)
    for z in (0.12, 0.4, 1.235):
        band(m, 0.037, 0.016, (0, 0, z), 16)
    pleated(m, 1.31, 1.62, 0.27, 0.17)
    spider(m, 1.60, 0.165)
    m.ball(0.018, (0, 0, 1.63), n=10, rings=6, mat=BRONZE)
    m.ball(0.05, (0, 0, 1.44), n=12, rings=6, mat="shade", jitter=0)
    m.anchor("light_anchor", (0, 0, 1.42))
    return m


def floor_lamp_b():
    """Deco torchiere: reeded shaft and a stepped bronze bowl lit from inside."""
    m = model("floor_lamp_b")
    m.lathe([(0, 0), (0.17, 0), (0.172, 0.02), (0.13, 0.024), (0.128, 0.044), (0.09, 0.048), (0.088, 0.07), (0, 0.072)], n=32, mat=BRONZE)
    wall(m, reeds([(x * 0.026, y * 0.026) for x, y in circle(1, 9)], 0.006), 0.068, 1.46)
    for z in (0.09, 0.62, 1.44):
        for k in (-1, 0, 1):
            band(m, 0.042 - 0.004 * abs(k), 0.014, (0, 0, z + 0.017 * k), 16)
    m.lathe([(0, 1.45), (0.05, 1.46), (0.06, 1.49), (0.1, 1.5), (0.115, 1.535), (0.165, 1.548), (0.185, 1.595), (0.24, 1.61), (0.262, 1.66), (0.254, 1.66), (0.23, 1.62), (0.1, 1.6), (0, 1.6)], n=32, mat=BRONZE)
    m.lathe([(0.235, 1.632), (0.2, 1.65), (0.1, 1.664), (0, 1.668)], n=28, mat="shade", jitter=0)
    # three stepped fins on the bowl
    for k in range(3):
        with m.at(rot=(0, 0, 120 * k)):
            m.prism([(0.03, 1.36), (0.05, 1.36), (0.05, 1.42), (0.09, 1.42), (0.09, 1.47), (0.14, 1.47), (0.14, 1.515), (0.2, 1.53), (0.2, 1.6), (0.03, 1.5)], 0.01, (0, 0.005, 0), (90, 0, 0), mat=WOOD, r=0.002)
    m.anchor("light_anchor", (0, 0, 1.72))
    return m


def desk_lamp_a():
    """Banker's lamp: green glass trough on a bronze column."""
    m = model("desk_lamp_a", ("desk",))
    m.prism([(x, y * 0.72) for x, y in circle(0.11, 24)], 0.018, mat=WOOD, r=0.005)
    m.lathe([(0, 0.017), (0.06, 0.017), (0.055, 0.026), (0.024, 0.034), (0.018, 0.05), (0.024, 0.064), (0.012, 0.078), (0.01, 0.2), (0.017, 0.215), (0.01, 0.23), (0.01, 0.30), (0, 0.30)], n=16, mat=BRONZE)
    # glass: half trough with quarter-sphere ends
    half, r, n = 0.10, 0.075, 10
    rows = [(-half - r * math.cos(a) * 0.62, r * math.sin(a)) for a in (math.radians(v) for v in (6, 30, 60))] + [(-half, r)]
    rows += [(-x, q) for x, q in rows[::-1]]
    V = [(x, q * math.cos(math.pi * k / n), q * 0.95 * math.sin(math.pi * k / n)) for t in (1, 0.93) for x, q in ((x * (1 if t == 1 else 0.98), q * t) for x, q in rows) for k in range(n + 1)]
    F, w, h = [], n + 1, len(rows)
    for i in range(h - 1):
        for k in range(n):
            a, b = i * w + k, (i + 1) * w + k
            F.append((a, b, b + 1, a + 1))
            F.append((a + h * w + 1, b + h * w + 1, b + h * w, a + h * w))
    with m.at((0, -0.035, 0.275), (-14, 0, 0)):
        m.add(V, F, "banker", jitter=0)
        for y in (-r, r):
            m.tube([(-half, y, 0.001), (half, y, 0.001)], 0.004, n=5, mat=BRONZE)
        m.cyl(0.016, 0.022, (0, 0.0, r * 0.95 + 0.004), n=12, mat=BRONZE)
        for s in (-1, 1):
            m.ball(0.012, (s * (half + r * 0.62), 0, 0.01), n=8, rings=4, mat=BRONZE)
        m.cyl(0.018, 0.2, (0, 0, 0.022), AXIS["x"], n=10, mat="banker", jitter=0)
        m.anchor("light_anchor", (0, 0, -0.01))
    m.tube([(0, 0, 0.29), (0, -0.01, 0.335), (0, -0.018, 0.348)], 0.008, n=8, mat=BRONZE)
    m.tube([(0.05, -0.04, 0.27), (0.05, -0.04, 0.17)], 0.0016, n=4, mat=BRONZE)      # pull chain
    m.ball(0.006, (0.05, -0.04, 0.168), n=8, rings=4, mat=BRONZE)
    return m


def desk_lamp_b():
    """Ebony globes stacked on bronze discs under a small pleated shade."""
    m = model("desk_lamp_b", ("desk",))
    m.box((0.15, 0.15, 0.022), (0, 0, 0.011), mat=BRONZE, r=0.004)
    m.box((0.115, 0.115, 0.016), (0, 0, 0.03), mat=WOOD, r=0.004)
    z = 0.036
    for r in (0.047, 0.037, 0.028):
        m.cyl(r * 0.62, 0.008, (0, 0, z + 0.004), n=16, bev=0.003, mat=BRONZE)
        m.ball(r, (0, 0, z + 0.004 + r), n=16, rings=8, mat=WOOD)
        z += 2 * r
    m.cyl(0.018, 0.02, (0, 0, z + 0.006), n=14, mat=BRONZE)
    m.cyl(0.005, 0.17, (0, 0, z + 0.08), n=8, mat=BRONZE)
    pleated(m, 0.29, 0.43, 0.13, 0.085, n=22)
    spider(m, 0.42, 0.083)
    m.ball(0.01, (0, 0, 0.432), n=8, rings=6, mat=BRONZE)
    m.ball(0.028, (0, 0, 0.345), n=10, rings=6, mat="shade", jitter=0)
    m.anchor("light_anchor", (0, 0, 0.33))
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


FILES = {"furniture/dark_executive/dark_executive.glb": models}
