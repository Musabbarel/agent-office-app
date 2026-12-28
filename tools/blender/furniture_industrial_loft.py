"""Furniture style "industrial loft": warm walnut tops, black steel frames,
cognac leather, small brass hardware.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours the slots primary (walnut), secondary (steel), accent (leather).
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from kit import Model, mat  # loads bpy, which provides mathutils
from mathutils import Matrix, Vector

STYLE = "industrial_loft"
MATS = {
    "primary": mat("#a5653b", "wood", 1.0),
    "secondary": mat("#25262a", "metal", 1.0, metal=0.7),
    "accent": mat("#8f4a28", "leather", 0.5),
    "shade": mat("#f3e3c6", "fabric", 0.25, emit="#ffc684", emit_strength=0.9),
}
WOOD, STEEL, HIDE = "primary", "secondary", "accent"
SEAT, TOP = 0.46, 0.75


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- curves ----------
def fillet(pts, r, n=4, closed=False):
    """Polyline with its corners rounded by (up to) r. Works in 2D and 3D."""
    P = [Vector(p) for p in pts]
    out = []
    for i, p in enumerate(P):
        if not closed and i in (0, len(P) - 1):
            out.append(p)
            continue
        a, b = P[i - 1] - p, P[(i + 1) % len(P)] - p
        q = min(r, a.length * 0.48, b.length * 0.48)
        s, e = p + a.normalized() * q, p + b.normalized() * q
        out += [s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t * t for t in (k / n for k in range(n + 1))]
    return [tuple(v) for v in out]


def round_rect(w, d, r, n=4):
    return fillet([(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)], r, n, closed=True)


def circle(r, n=32):
    return [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def spline(pts, n=6):
    """Smooth curve through all points (Catmull-Rom)."""
    P = [Vector(p) for p in pts]
    P = [2 * P[0] - P[1], *P, 2 * P[-1] - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for k in range(n):
            t = k / n
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return [*out, P[-2]]


# ---------- soft and bent parts ----------
def pad(m, size, loc=(0, 0, 0), rot=(0, 0, 0), r=0.04, crown=0.012, grid=(3, 3), rs=2, dent=None, mat=HIDE, **kw):
    """Upholstered block: round edges, top and bottom slightly domed. `size` includes
    the dome. dent(x, y) -> depth pressed into the top (buttons, seams)."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2 - crown
    r = min(r, hx, hy, hz)

    def steps(h, mid):
        rim = [h - r * (1 - math.tan(math.pi / 4 * k / rs)) for k in range(rs, 0, -1)]
        inner = [-(h - r) + 2 * (h - r) * k / mid for k in range(mid + 1)] if h - r > 1e-5 else [0]
        return [-v for v in rim] + inner + rim[::-1]

    S = [steps(hx, grid[0]), steps(hy, grid[1]), steps(hz, 1)]
    H = (hx, hy, hz)
    V, F, ids = [], [], {}

    def vert(p):
        key = tuple(round(c, 6) for c in p)
        if key not in ids:
            q = [max(-(h - r), min(h - r, c)) for c, h in zip(p, H)]
            d = Vector([a - b for a, b in zip(p, q)])
            v = Vector(q) + d.normalized() * r
            f = max(0, 1 - (v.x / hx) ** 2) * max(0, 1 - (v.y / hy) ** 2)
            v.z += crown * math.sqrt(f) * v.z / hz
            if dent and p[2] > hz - r:
                v.z -= dent(v.x, v.y)
            ids[key] = len(V)
            V.append(v[:])
        return ids[key]

    for ax in range(3):
        a, b = (ax + 1) % 3, (ax + 2) % 3
        for s in (-1, 1):
            for i in range(len(S[a]) - 1):
                for j in range(len(S[b]) - 1):
                    q = []
                    for u, v in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        p = [0, 0, 0]
                        p[ax], p[a], p[b] = s * H[ax], S[a][u], S[b][v]
                        q.append(vert(p))
                    F.append(q if s > 0 else q[::-1])
    with m.at(loc, rot):
        m.add(V, F, mat, **kw)


def buttons(points, depth=0.02, width=0.05):
    return lambda x, y: sum(depth * math.exp(-((x - a) ** 2 + (y - b) ** 2) / width**2) for a, b in points)


def piping(m, w, d, loc, rot=(0, 0, 0), corner=0.04, r=0.005, mat=HIDE):
    """Welt cord around a rectangular cushion, in the plane of loc."""
    with m.at(loc, rot):
        m.tube([(x, y, 0) for x, y in round_rect(w, d, corner, 3)], r, n=5, mat=mat, closed=True)


def shell(m, path, w, t, mat=HIDE, e=None, cr=0.0, bow=0.0, ribs=0, rib=0.006, per=4, nu=2, width=None, shift=None, across=False, **kw):
    """Bent sheet: a (y, z) path widened by w along X, t thick, with round edges.
    The left side of the path (above, for a path to the back) is the sitter side.
    e edge radius, cr corner radius, bow lifts the long edges (bucket shape),
    ribs = stitched channels across the path, across = wood grain runs along X, width(s) and shift(s) vary the
    width and its middle. Returns P(s, u, h): a point on the middle surface,
    s 0..1 along, u -1..1 across, h metres above it."""
    P = [Vector(p) for p in path]
    L = [0.0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    full = L[-1]
    e = e if e is not None else t * 0.45
    arc = [0, 0.3, 1]                       # rim samples: 1 - cos
    S = {round(x, 5) for x in L if e * 1.4 < x < full - e * 1.4}
    if ribs:
        S = {full * k / (ribs * per) for k in range(ribs * per + 1)}
        S = {x for x in S if e * 1.2 < x < full - e * 1.2}
    rim = [e * a for a in arc] + ([cr * a for a in (0.12, 0.3, 0.6, 1)] if cr else [])
    S = sorted(S | {min(x, full / 2) for x in rim} | {max(full - x, full / 2) for x in rim})
    S = [x for i, x in enumerate(S) if i == 0 or x - S[i - 1] > 1e-4]

    def frame(x):
        i = next((k for k in range(1, len(L) - 1) if L[k] >= x), len(L) - 1)
        f = (x - L[i - 1]) / (L[i] - L[i - 1])
        T = [(P[min(k + 1, len(P) - 1)] - P[max(k - 1, 0)]).normalized() for k in (i - 1, i)]
        d = (T[0] * (1 - f) + T[1] * f).normalized()
        return P[i - 1].lerp(P[i], f), Vector((-d.y, d.x))

    def half(x):
        h = (width(x / full) if width else w) / 2
        c = min(x, full - x)
        return h - (cr - math.sqrt(max(cr * cr - (cr - c) ** 2, 0)) if cr and c < cr else 0)

    def point(x, off, h):
        p, n = frame(x)
        q = p + n * (h + bow * (off / (w / 2)) ** 2)
        return (off + (shift(x / full) if shift else 0), q.x, q.y)

    V, F, uv = [], [], []
    cols = 2 * len(arc) + nu - 1
    tu = m.mats[mat]["tile"] or 1
    ou, ov = m.rng.random(), m.rng.random()
    for x in S:
        hw = half(x)
        U = [-hw + e * a for a in arc]
        U += [-hw + e + 2 * (hw - e) * k / nu for k in range(1, nu)] + [-u for u in U[::-1]]
        for side in (1, -1):
            for u in U:
                dx, du = max(0, e - min(x, full - x)), max(0, e - (hw - abs(u)))
                h = t / 2 - e + e * math.sqrt(max(0, 1 - (dx * dx + du * du) / (e * e)))
                if ribs:
                    h += rib * (abs(math.sin(math.pi * ribs * x / full)) ** 0.6 - 1) * (h * 2 / t)
                V.append(point(x, u, side * h))
    n = 2 * cols

    def quad(a, b, c, d):
        F.append((a, b, c, d))
        q = [(S[i // n] / tu + ou, (V[i][0] + (i % n >= cols) * t) / tu + ov) for i in (a, b, c, d)]
        uv.append([(v, u) for u, v in q] if across else q)

    for i in range(len(S) - 1):
        a, b = i * n, (i + 1) * n
        for k in range(cols - 1):
            quad(a + k, a + k + 1, b + k + 1, b + k)
            quad(a + cols + k + 1, a + cols + k, b + cols + k, b + cols + k + 1)
        quad(a + cols, a, b, b + cols)
        quad(a + cols - 1, a + n - 1, b + n - 1, b + cols - 1)
    z = (len(S) - 1) * n
    for k in range(cols - 1):
        quad(k + 1, k, k + cols, k + cols + 1)
        quad(z + k, z + k + 1, z + k + cols + 1, z + k + cols)
    m.add(V, F, mat, None, uv, **kw)
    return lambda s, u, h=0: point(s * full, u * half(s * full), h)


# Local frames for shell(): the path runs in another plane than Y-Z.
def turned(x, y, z):
    """Euler angles (degrees) of the frame with these local axes."""
    return tuple(math.degrees(a) for a in Matrix((x, y, z)).transposed().to_euler())


PLAN = turned((0, 0, 1), (1, 0, 0), (0, 1, 0))      # path (x, y) on the floor plan, width = height
FACE = turned((0, 0, -1), (1, 0, 0), (0, -1, 0))    # path (x, forward), width = height


# ---------- steel parts and hardware ----------
def bar(m, a, b, w, d=None, mat=STEEL, r=0.004, **kw):
    """Square tube from a to b."""
    a, b = Vector(a), Vector(b)
    rot = tuple(math.degrees(v) for v in (b - a).to_track_quat("Z", "Y").to_euler())
    m.box((w, d or w, (b - a).length), (a + b) / 2, rot, mat=mat, r=r, **kw)


AXIS = {"x": (0, 90, 0), "y": (90, 0, 0), "z": (0, 0, 0)}


def bolt(m, loc, axis="z", r=0.009, mat=STEEL):
    m.cyl(r, 0.012, loc, AXIS[axis], n=6, bev=0.003, mat=mat)


def flange(m, loc, axis="z", r=0.045):
    m.cyl(r, 0.01, loc, AXIS[axis], n=16, bev=0.003, mat=STEEL)


def collar(m, loc, axis="z", r=0.026, h=0.035):
    m.cyl(r, h, loc, AXIS[axis], n=12, bev=0.006, mat=STEEL)


def bar_handle(m, loc, w=0.14, upright=False):
    """Brass bar pull on a front face (loc is on the face)."""
    with m.at(loc, (0, 90, 0) if upright else (0, 0, 0)):
        m.tube([(-w / 2, -0.028, 0), (w / 2, -0.028, 0)], 0.006, mat="brass")
        for s in (-1, 1):
            m.tube([(s * w * 0.36, 0.002, 0), (s * w * 0.36, -0.028, 0)], 0.005, n=6, mat="brass")


def cup_handle(m, loc, w=0.1):
    """Half-round brass cup pull, open below."""
    with m.at(loc):
        n = 6
        out = [(-0.034 * math.sin(math.pi / 2 * i / n), 0.022 - 0.04 * (1 - math.cos(math.pi / 2 * i / n))) for i in range(n + 1)][::-1]
        shell(m, out, w, 0.005, "brass", e=0.0015, cr=0.02, nu=1)
        m.box((w * 1.12, 0.004, 0.012), (0, -0.002, 0.026), mat="brass", r=0.0015)


def drawer(m, w, h, loc, handle="bar", mat=WOOD):
    """Front panel; loc is the centre of its back face."""
    x, y, z = loc
    m.box((w, 0.02, h), (x, y - 0.01, z), mat=mat, r=0.004, seg=1, jitter=0.07, grain=0)
    if handle == "bar":
        bar_handle(m, (x, y - 0.02, z), min(0.16, w * 0.45))
    elif handle == "cup":
        cup_handle(m, (x, y - 0.02, z + 0.005))


def planks(m, w, d, z, t, n, mat=WOOD, y=0.0, x=0.0):
    """Top of n boards along X; z is the upper face."""
    b = d / n
    for i in range(n):
        m.box((w, b - 0.0025, t), (x, y - d / 2 + b * (i + 0.5), z - t / 2), mat=mat, r=0.004, jitter=0.14, grain=0)
    m.box((w - 0.01, d - 0.03, 0.004), (x, y, z - t * 0.4), mat=STEEL, r=0)      # dark joints


def slab(m, outline, z, t, mat=WOOD, r=0.006, seg=2, **kw):
    m.prism(outline, t, (0, 0, z - t), mat=mat, r=r, seg=seg, **kw)


def ring(m, r, th, z0, z1, mat=STEEL, n=32, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Flat hoop with outer radius r and wall th."""
    m.lathe([(r - th, z0), (r, z0), (r, z1), (r - th, z1), (r - th, z0)], loc, rot, n=n, mat=mat)


def feet(m, points, r=0.018, h=0.02):
    for x, y in points:
        m.cyl(r, h, (x, y, h / 2), n=10, bev=0.004, mat=STEEL)


def wheel(m, r, w, loc, spokes=5, axis="y"):
    """Cast iron cart wheel."""
    with m.at(loc, AXIS[axis]):
        ring(m, r, r * 0.17, -w / 2, w / 2, n=24)
        m.cyl(r * 0.24, w * 1.35, n=12, mat=STEEL)
        for i in range(spokes):
            a = 2 * math.pi * i / spokes
            c, s = math.cos(a), math.sin(a)
            bar(m, (c * r * 0.2, s * r * 0.2, 0), (c * r * 0.86, s * r * 0.86, 0), w * 0.45, w * 0.55)


# ---------- desks ----------
def desk_anchors(m, front, z=TOP, back=0.18, key_z=None, spots=()):
    m.anchor("seat_anchor", (0, front - 0.25, SEAT), yaw=180)
    m.anchor("keyboard_anchor", (0, front + 0.15, key_z or z))
    m.anchor("monitor_anchor", (0, back, z))
    surfaces(m, [(*p, z) for p in spots])


def surfaces(m, points):
    for i, p in enumerate(points):
        m.anchor(f"surface_{i + 1}", p)


def desk_a():
    """Plank top on two steel A-frames with a cross brace and a hung drawer."""
    m = model("desk_a")
    planks(m, 1.784, 0.9, TOP, 0.04, 4)
    for s in (-1, 1):
        m.box((0.008, 0.9, 0.036), (s * 0.896, 0, TOP - 0.021), mat=STEEL, r=0.002)
        for y in (-0.33, 0, 0.33):
            bolt(m, (s * 0.901, y, TOP - 0.021), "x", 0.007, "brass")
        x = s * 0.76
        for t in (-1, 1):
            bar(m, (x, t * 0.385, 0.015), (x, t * 0.31, 0.69), 0.045)
            m.box((0.07, 0.07, 0.014), (x, t * 0.386, 0.007), mat=STEEL, r=0.004)
        m.box((0.05, 0.8, 0.03), (x, 0, 0.695), mat=STEEL, r=0.004)
        m.box((0.03, 0.70, 0.03), (x, 0, 0.17), mat=STEEL, r=0.004)
        # gusset plates with bolts where leg and top rail meet
        for t in (-1, 1):
            m.box((0.008, 0.13, 0.1), (x + s * 0.027, t * 0.3, 0.655), mat=STEEL, r=0.003)
            for dy, dz in ((-0.035, 0.025), (0.035, 0.025), (0, -0.025)):
                bolt(m, (x + s * 0.034, t * 0.3 + dy, 0.655 + dz), "x", 0.007)
    for y in (-0.345, 0.345):
        m.box((1.47, 0.03, 0.03), (0, y, 0.695), mat=STEEL, r=0.004)
    y = 0.352
    for s, o in ((-1, -0.007), (1, 0.007)):
        bar(m, (s * 0.745, y + o, 0.17), (-s * 0.745, y + o, 0.64), 0.022, 0.008, r=0.002)
    m.cyl(0.045, 0.03, (0, y, 0.405), AXIS["y"], n=16, mat=STEEL)
    bolt(m, (0, y + 0.017, 0.405), "y", 0.012, "brass")
    # drawer box under the top, right of the knees
    m.box((0.36, 0.5, 0.1), (0.53, -0.07, 0.63), mat=STEEL, r=0.006)
    drawer(m, 0.35, 0.088, (0.53, -0.32, 0.63))
    # cable tray
    m.box((0.9, 0.12, 0.012), (-0.1, 0.24, 0.62), mat=STEEL, r=0.003)
    for x in (-0.5, 0.3):
        m.box((0.02, 0.125, 0.096), (x, 0.24, 0.664), mat=STEEL, r=0.002)
    desk_anchors(m, -0.45, spots=((-0.68, -0.22), (0.68, -0.22), (-0.68, 0.22), (0.68, 0.22), (-0.42, 0.02), (0.42, 0.02)))
    return m


def desk_b():
    """Rounded slab on a steel drawer pedestal and a bent pipe leg."""
    m = model("desk_b")
    slab(m, round_rect(1.9, 0.9, 0.09, 5), TOP, 0.036, r=0.009)
    slab(m, round_rect(1.84, 0.84, 0.07, 4), 0.714, 0.02, STEEL, r=0.003, seg=1)
    # pedestal
    px, pw = -0.66, 0.42
    m.box((pw - 0.06, 0.66, 0.05), (px, 0.01, 0.025), mat=STEEL, r=0.004)
    m.box((pw, 0.76, 0.645), (px, 0, 0.3715), mat=STEEL, r=0.012, seg=2)
    z = 0.68
    for h in (0.14, 0.17, 0.27):
        drawer(m, pw - 0.04, h, (px, -0.379, z - h / 2), "cup")
        z -= h + 0.012
    for s in (-1, 1):          # pressed side panels
        m.box((0.008, 0.6, 0.5), (px + s * (pw / 2), 0, 0.375), mat=STEEL, r=0.0035)
    # pipe leg
    lx = 0.8
    m.tube(fillet([(lx, -0.34, 0.694), (lx, -0.34, 0.024), (lx, 0.34, 0.024), (lx, 0.34, 0.694)], 0.09), 0.021, mat=STEEL)
    for y in (-0.34, 0.34):
        flange(m, (lx, y, 0.689), r=0.055)
        collar(m, (lx, y, 0.3), r=0.029)
    m.tube([(px + pw / 2, 0.34, 0.3), (lx, 0.34, 0.3)], 0.017, mat=STEEL)
    m.tube([(lx, -0.34, 0.3), (lx, 0.34, 0.3)], 0.017, mat=STEEL)
    flange(m, (px + pw / 2 + 0.005, 0.34, 0.3), "x", 0.04)
    # walnut modesty rail behind the knees
    m.box((1.2, 0.02, 0.17), (0.16, 0.34, 0.585), mat=WOOD, r=0.005)
    for x in (-0.3, 0.55):
        m.box((0.035, 0.012, 0.2), (x, 0.324, 0.6), mat=STEEL, r=0.003)
        bolt(m, (x, 0.317, 0.55), "y", 0.007, "brass")
    desk_anchors(m, -0.45, spots=((-0.72, -0.2), (0.72, -0.2), (-0.72, 0.2), (0.72, 0.22), (-0.44, 0.05), (0.45, 0.05)))
    return m


def corner_plates(m, hx, hy, z, size=0.09):
    """L-shaped steel corners, 2 mm proud of the top."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            with m.at((sx * hx, sy * hy, z), scale=(sx, sy, 1)):
                k, b = size, 0.032
                m.prism([(-k, -b), (-k, 0), (0, 0), (0, -k), (-b, -k), (-b, -b)][::-1], 0.012, (0.002, 0.002, -0.0095), mat=STEEL, r=0.002)
                m.cyl(0.006, 0.005, (-0.015, -0.015, 0.004), n=8, bev=0.002, mat="brass")


def desk_lead_a():
    """Heavy twin-pedestal desk with steel-capped corners and a leather writing mat."""
    m = model("desk_lead_a")
    w, d = 2.3, 1.05
    planks(m, w, d, TOP, 0.05, 4)
    corner_plates(m, w / 2, d / 2, TOP)
    m.box((w - 0.08, d - 0.08, 0.014), (0, 0, 0.693), mat=STEEL, r=0.003)
    for s in (-1, 1):
        x, pw = s * 0.8, 0.5
        m.box((pw - 0.05, 0.8, 0.07), (x, 0, 0.035), mat=STEEL, r=0.004)
        m.box((pw, 0.86, 0.616), (x, 0, 0.378), mat=WOOD, r=0.006, grain=1)
        for sx in (-1, 1):     # steel angle profiles on the four edges
            for sy in (-1, 1):
                m.box((0.036, 0.036, 0.612), (x + sx * (pw / 2 - 0.014), sy * 0.416, 0.378), mat=STEEL, r=0.003)
                for z in (0.12, 0.64):
                    bolt(m, (x + sx * (pw / 2 + 0.005), sy * 0.416, z), "x", 0.007, "brass")
        z = 0.672
        for h in ((0.13, 0.2, 0.23) if s < 0 else (0.13, 0.442)):
            drawer(m, pw - 0.07, h, (x, -0.429, z - h / 2), None if h > 0.4 else "bar")
            z -= h + 0.012
        if s > 0:
            bar_handle(m, (x - 0.16, -0.449, 0.33), 0.16, upright=True)
    m.box((1.1, 0.025, 0.46), (0, 0.33, 0.45), mat=WOOD, r=0.004, grain=0)
    for z in (0.235, 0.665):
        m.box((1.1, 0.036, 0.03), (0, 0.33, z), mat=STEEL, r=0.003)
    pad(m, (0.96, 0.46, 0.008), (0, -0.255, TOP + 0.004), r=0.003, crown=0, grid=(1, 1), rs=1)
    piping(m, 0.92, 0.42, (0, -0.255, TOP + 0.0078), corner=0.02, r=0.0022)
    desk_anchors(m, -d / 2, back=0.2, key_z=TOP + 0.008, spots=((-0.9, -0.25), (0.9, -0.25), (-0.9, 0.22), (0.9, 0.22), (-0.6, 0.0), (0.6, 0.0), (-0.55, 0.36), (0.55, 0.36)))
    return m


def desk_lead_b():
    """Bow-back top on riveted X-trestles, with a leather privacy panel."""
    m = model("desk_lead_b")
    arc = [(1.2 - 2.4 * k / 12, 0.4 + 0.15 * (1 - (1 - k / 6) ** 2)) for k in range(13)]
    outline = [(-1.2, -0.46), (-1.19, -0.49), (-1.16, -0.5), (1.16, -0.5), (1.19, -0.49), (1.2, -0.46)] + arc
    slab(m, outline, TOP, 0.05, r=0.012)
    m.box((1.9, 0.7, 0.012), (0, 0, 0.694), mat=STEEL, r=0.003)
    for s in (-1, 1):
        x = s * 0.88
        for t, o in ((-1, -0.021), (1, 0.021)):
            a, b = (x + o, t * 0.4, 0.03), (x + o, -t * 0.36, 0.67)
            bar(m, a, b, 0.04, 0.07)
        for y, z, l in ((0, 0.015, 0.92), (0, 0.679, 0.84)):
            m.box((0.1, l, 0.03 if z < 0.1 else 0.02), (x, y, z), mat=STEEL, r=0.004)
        m.cyl(0.075, 0.1, (x, 0, 0.36), AXIS["x"], n=20, bev=0.008, mat=STEEL)
        for k in range(6):
            a = math.pi / 3 * k
            bolt(m, (x + s * 0.052, 0.05 * math.cos(a), 0.36 + 0.05 * math.sin(a)), "x", 0.008, "brass")
        for y in (-0.42, 0.42):
            bolt(m, (x, y, 0.032), "z", 0.012)
    m.tube([(-0.84, 0, 0.36), (0.84, 0, 0.36)], 0.028, n=12, mat=STEEL)
    # privacy panel at the back
    for z in (0.33, 0.655):
        m.tube([(-0.8, 0.33, z), (0.8, 0.33, z)], 0.011, mat=STEEL)
    for x in (-0.78, 0.78):
        m.box((0.03, 0.03, 0.37), (x, 0.33, 0.505), mat=STEEL, r=0.003)
    for i in range(3):
        pad(m, (0.499, 0.32, 0.036), (-0.5 + 0.5 * i, 0.33, 0.492), (90, 0, 0), r=0.014, crown=0.003, rs=1)
    # two hung drawers
    for s in (-1, 1):
        m.box((0.4, 0.5, 0.105), (s * 0.6, -0.14, 0.636), mat=STEEL, r=0.006)
        drawer(m, 0.39, 0.092, (s * 0.6, -0.39, 0.636), "cup")
    desk_anchors(m, -0.5, back=0.22, spots=((-0.95, -0.24), (0.95, -0.24), (-0.95, 0.18), (0.95, 0.18), (-0.6, -0.05), (0.6, -0.05), (-0.55, 0.33), (0.55, 0.33)))
    return m


# ---------- chairs ----------
def swivel_base(m, top, R=0.295):
    """Five-star base with twin-wheel castors and gas column up to z = top."""
    for i in range(5):
        with m.at(rot=(0, 0, 90 + 72 * i)):
            bar(m, (0, -0.03, 0.1), (0, -R - 0.012, 0.072), 0.036, 0.026, r=0.007)
            m.cyl(0.009, 0.03, (0, -R, 0.056), n=8, mat=STEEL)
            m.box((0.018, 0.038, 0.028), (0, -R + 0.004, 0.042), mat=STEEL, r=0.005)
            for s in (-1, 1):
                m.cyl(0.028, 0.017, (s * 0.018, -R, 0.028), AXIS["x"], n=10, bev=0.005, mat=STEEL)
    m.cyl(0.05, 0.06, (0, 0, 0.1), n=16, bev=0.01, mat=STEEL)
    m.cyl(0.03, 0.13, (0, 0, 0.19), n=14, mat=STEEL)
    m.cyl(0.018, top - 0.25, (0, 0, (top + 0.25) / 2), n=12, mat="chrome")


def office_chair_a():
    """High-back sling chair: one ribbed leather sheet between two steel rails."""
    m = model("office_chair_a")
    swivel_base(m, 0.39)
    m.box((0.2, 0.24, 0.035), (0, 0, 0.385), mat=STEEL, r=0.01, seg=2)
    side = spline([(-0.275, 0.385), (-0.255, 0.43), (-0.2, 0.44), (0, 0.44), (0.16, 0.44), (0.235, 0.475), (0.27, 0.56), (0.31, 0.78), (0.345, 0.98), (0.36, 1.08), (0.385, 1.13)], 4)
    P = shell(m, side, 0.52, 0.04, ribs=20, rib=0.008, per=3, e=0.012, nu=1)
    for s in (-1, 1):
        m.tube([(s * 0.266, y, z) for y, z in side], 0.013, mat=STEEL)
        # arm loop with leather rest
        m.tube(fillet([(s * 0.266, -0.1, 0.44), (s * 0.311, -0.12, 0.47), (s * 0.311, -0.15, 0.66), (s * 0.311, 0.2, 0.66), (s * 0.266, 0.292, 0.68)], 0.06), 0.01, mat=STEEL)
        pad(m, (0.05, 0.25, 0.028), (s * 0.311, 0.0, 0.676), r=0.012, crown=0.002, grid=(1, 1))
    for y in (-0.09, 0.1):
        m.box((0.53, 0.035, 0.014), (0, y, 0.409), mat=STEEL, r=0.004)
    a, b = P(0.70, 0, -0.026), P(0.985, 0, -0.024)
    m.tube([(-0.262, a[1], a[2]), (0.262, a[1], a[2])], 0.01, mat=STEEL)
    m.tube([(-0.262, b[1], b[2]), (0.262, b[1], b[2])], 0.01, mat=STEEL)
    m.tube(fillet([(0.08, 0.02, 0.385), (0.2, 0.02, 0.385), (0.23, 0.0, 0.375)], 0.02), 0.006, mat="chrome")
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Low workshop chair: bent walnut shells with leather pads, no arms."""
    m = model("office_chair_b")
    swivel_base(m, 0.38)
    m.box((0.17, 0.2, 0.03), (0, 0, 0.383), mat=STEEL, r=0.008, seg=2)
    seat = spline([(-0.27, 0.375), (-0.25, 0.4), (-0.2, 0.407), (0.18, 0.407), (0.25, 0.42)], 3)
    shell(m, seat, 0.54, 0.016, WOOD, e=0.004, cr=0.11, nu=4)
    cushion = [(-0.25 + 0.08 * k, 0.436 - 0.005 * (k / 3 - 1) ** 2) for k in range(7)]
    shell(m, cushion, 0.5, 0.048, e=0.022, cr=0.1, bow=-0.006, nu=4)
    piping(m, 0.498, 0.478, (0, -0.01, 0.43), corner=0.12, r=0.0045)
    for x in (-0.1, 0.1):
        for y in (-0.11, 0.09):
            m.cyl(0.011, 0.007, (x, y, 0.4605), n=10, bev=0.003, mat="brass")
    # wrap-around back
    back = spline([(0.25, 0.60), (0.265, 0.68), (0.285, 0.80), (0.315, 0.92)], 3)
    shell(m, back, 0.54, 0.016, WOOD, e=0.004, cr=0.09, bow=0.11, nu=6, across=True)
    shell(m, [(y - 0.02, z) for y, z in [(p.x, p.y) for p in back][1:-1]], 0.46, 0.032, cr=0.07, bow=0.08, nu=6, e=0.012)
    m.tube(fillet([(0, 0.06, 0.385), (0, 0.33, 0.385), (0, 0.318, 0.80)], 0.09, 6), 0.014, mat=STEEL)
    m.box((0.12, 0.02, 0.15), (0, 0.3, 0.745), (-9, 0, 0), mat=STEEL, r=0.005)
    for x in (-0.04, 0.04):
        for z in (0.69, 0.80):
            bolt(m, (x, 0.312 + (z - 0.745) * 0.16, z), "y", 0.008, "brass")
    m.tube(fillet([(0.06, -0.02, 0.385), (0.21, -0.02, 0.385), (0.24, -0.03, 0.375)], 0.02), 0.006, mat="chrome")
    m.ball(0.012, (0.24, -0.03, 0.375), n=8, rings=6, mat=STEEL)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Leather bucket chair on four thin splayed steel legs."""
    m = model("meeting_chair_a")
    side = spline([(-0.265, 0.40), (-0.24, 0.435), (-0.18, 0.445), (-0.02, 0.438), (0.12, 0.445), (0.205, 0.49), (0.25, 0.58), (0.285, 0.72), (0.305, 0.86)], 4)
    w = lambda s: 0.53 + 0.05 * math.sin(math.pi * min(s * 1.25, 1)) - 0.07 * max(0, s - 0.6) / 0.4
    P = shell(m, side, 0.54, 0.044, e=0.018, cr=0.13, bow=0.06, nu=8, width=w)
    S = [0, 0.006, 0.02, 0.05, 0.09, 0.13, *(0.13 + 0.074 * k for k in range(1, 10)), 0.87, 0.91, 0.95, 0.98, 0.994, 1]
    U = (0.75, 0.4, 0, -0.4, -0.75)
    rim = [P(k, 1) for k in S] + [P(1, u) for u in U] + [P(k, -1) for k in S[::-1]] + [P(0, u) for u in U[::-1]]
    m.tube(rim, 0.006, n=5, mat=HIDE, closed=True)
    for u in (-0.42, 0.42):    # double-stitched seams
        m.tube([P(k / 16, u, 0.0215) for k in range(1, 16)], 0.0035, n=5, mat=HIDE)
    m.box((0.3, 0.3, 0.012), (0, 0, 0.409), mat=STEEL, r=0.004)
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.tube([(sx * 0.13, sy * 0.12, 0.405), (sx * 0.24, sy * 0.25, 0.012)], [0.014, 0.009], n=8, mat=STEEL)
            m.cyl(0.013, 0.012, (sx * 0.241, sy * 0.251, 0.006), n=8, mat=STEEL)
        m.tube([(sx * 0.194, -0.196, 0.177), (sx * 0.194, 0.196, 0.177)], 0.007, mat=STEEL)
    m.tube([(-0.194, 0, 0.177), (0.194, 0, 0.177)], 0.007, mat=STEEL)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Cantilever pipe chair with walnut back slats and a leather seat."""
    m = model("meeting_chair_b")
    x = 0.262
    half = [(x, 0.33, 0.86), (x, 0.262, 0.435), (x, -0.25, 0.435), (x, -0.235, 0.0135), (x, 0.24, 0.0135)]
    m.tube(fillet(half + [(-a, b, c) for a, b, c in half[::-1]], 0.075, 5), 0.013, mat=STEEL)
    for s in (-1, 1):
        m.ball(0.0145, (s * x, 0.33, 0.86), n=8, rings=6, mat="brass")
        for y in (-0.13, 0.15):
            m.cyl(0.016, 0.02, (s * 0.25, y, 0.435), AXIS["x"], n=10, mat="brass")
    pad(m, (0.495, 0.47, 0.055), (0, -0.01, 0.4325), r=0.02, crown=0.006, grid=(3, 8), dent=lambda a, b: 0.006 * math.exp(-((abs(b) - 0.12) / 0.014) ** 2))
    piping(m, 0.494, 0.469, (0, -0.01, 0.43), corner=0.03, r=0.004)
    for z in (0.63, 0.77):
        y = 0.262 + (z - 0.435) * 0.16 - 0.02
        shell(m, [(y + 0.035 * k / 3 * 0.16, z - 0.05 + 0.1 * k / 3) for k in range(4)], 0.56, 0.016, WOOD, e=0.005, cr=0.02, nu=1, across=True)
        for s in (-1, 1):
            m.cyl(0.009, 0.006, (s * x, y - 0.009, z), AXIS["y"], n=8, bev=0.002, mat="brass")
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Three-seat cognac club sofa: loose cushions, plump arms, steel feet."""
    m = model("sofa_a")
    for sx in (-1, 1):
        for y in (-0.36, 0.36):
            m.cyl(0.018, 0.12, (sx * 1.0, y, 0.06), r2=0.028, n=12, mat=STEEL)
    m.box((2.2, 0.82, 0.035), (0, 0, 0.13), mat=STEEL, r=0.005)
    pad(m, (2.1, 0.8, 0.18), (0, 0.0, 0.235), r=0.03, crown=0, grid=(1, 1))
    for s in (-1, 1):
        x = s * 1.075
        pad(m, (0.17, 0.9, 0.5), (x, 0, 0.395), r=0.07, crown=0.004, grid=(1, 1), rs=3)
        with m.at((x, -0.449, 0.395)):    # welt around the arm front
            piping(m, 0.07, 0.40, (0, 0.012, 0), (90, 0, 0), corner=0.03, r=0.006)
    pad(m, (2.0, 0.2, 0.64), (0, 0.35, 0.465), r=0.075, crown=0, grid=(1, 1), rs=3)
    for i in (-1, 0, 1):
        x = i * 0.66
        pad(m, (0.655, 0.6, 0.165), (x, -0.14, 0.3775), r=0.05, crown=0.014, grid=(4, 4))
        piping(m, 0.648, 0.592, (x, -0.14, 0.425), corner=0.05, r=0.005)
        with m.at((x, 0.205, 0.615), (78, 0, 0)):
            pad(m, (0.65, 0.4, 0.2), r=0.07, crown=0.025, grid=(7, 3), dent=buttons([(-0.15, 0), (0.15, 0)], 0.028, 0.045))
            piping(m, 0.645, 0.395, (0, 0, 0), corner=0.07, r=0.005)
            for bx in (-0.15, 0.15):
                m.ball(0.013, (bx, 0, 0.078), n=8, rings=4, mat=HIDE)
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.17, SEAT))
    return m


def sofa_b():
    """Open pipe-frame sofa: walnut platform and arm boards, channelled leather back."""
    m = model("sofa_b")
    m.box((2.2, 0.8, 0.045), (0, -0.01, 0.2775), mat=WOOD, r=0.008, seg=2)
    for y in (-0.36, 0.33):
        m.box((2.24, 0.04, 0.03), (0, y, 0.24), mat=STEEL, r=0.004)
    for s in (-1, 1):
        x = s * 1.12
        loop = fillet([(x, -0.41, 0.02), (x, -0.41, 0.6), (x, 0.4, 0.6), (x, 0.4, 0.02)], 0.07, 4, closed=True)
        m.tube(loop, 0.019, mat=STEEL, closed=True)
        m.box((0.075, 0.62, 0.028), (x, -0.02, 0.631), mat=WOOD, r=0.009, seg=2, grain=1)
        m.tube([(x, -0.41, 0.24), (x, 0.4, 0.24)], 0.015, mat=STEEL)
        for y in (-0.41, 0.4):
            collar(m, (x, y, 0.24), r=0.027, h=0.05)
        for y in (-0.26, 0.22):
            m.cyl(0.008, 0.006, (x, y, 0.646), n=8, bev=0.002, mat="brass")
    m.tube([(0, -0.36, 0.23), (0, -0.36, 0.0)], 0.016, mat=STEEL)
    m.tube([(0, 0.33, 0.23), (0, 0.33, 0.0)], 0.016, mat=STEEL)
    # back rail
    m.tube(fillet([(-1.12, 0.4, 0.3), (-1.06, 0.4, 0.3), (-1.06, 0.46, 0.76), (1.06, 0.46, 0.76), (1.06, 0.4, 0.3), (1.12, 0.4, 0.3)], 0.07), 0.016, mat=STEEL)
    for i in (-1, 0, 1):
        x = i * 0.70
        pad(m, (0.695, 0.69, 0.16), (x, -0.063, 0.38), r=0.035, crown=0.012, grid=(4, 3))
        piping(m, 0.692, 0.686, (x, -0.063, 0.425), corner=0.035, r=0.005)
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.16, SEAT))
    with m.at((0, 0.335, 0.62), (-9, 0, 0)):
        with m.at(rot=FACE):
            shell(m, [(-1.045, 0), (1.045, 0)], 0.44, 0.15, ribs=18, rib=0.022, per=4, e=0.06, nu=1)
    # belts that hold the back cushion to the rail
    for x in (-0.638, 0.058, 0.638):
        belt = fillet([(0.325, 0.80), (0.352, 0.838), (0.40, 0.836), (0.45, 0.805), (0.482, 0.775), (0.482, 0.735), (0.435, 0.70)], 0.02, 3)
        with m.at((x, 0, 0)):
            shell(m, belt, 0.04, 0.006, HIDE, e=0.002, nu=1)
            m.box((0.052, 0.01, 0.036), (0, 0.485, 0.765), mat="brass", r=0.003)
    return m


def armchair_a():
    """Barrel club chair: channelled leather wrap around a deep cushion."""
    m = model("armchair_a")
    plan = fillet([(-0.355, -0.35), (-0.355, 0.35), (0.355, 0.35), (0.355, -0.35)], 0.33, 10)
    rise = lambda s: 0.5 - 0.5 * math.cos(math.pi * min(1, max(0, (0.5 - abs(s - 0.5) - 0.12) / 0.26)))
    height = lambda s: 0.47 + 0.19 * rise(s)
    with m.at(rot=PLAN):
        P = shell(m, plan, 0.6, 0.13, ribs=25, rib=0.016, per=3, e=0.055, nu=2, width=height, shift=lambda s: 0.14 + height(s) / 2)
    m.box((0.6, 0.58, 0.16), (0, -0.03, 0.215), mat=HIDE, r=0.02, seg=2)
    m.box((0.575, 0.03, 0.12), (0, -0.33, 0.215), mat=WOOD, r=0.006, seg=2)
    pad(m, (0.585, 0.63, 0.18), (0, -0.05, 0.37), r=0.05, crown=0.014, grid=(4, 4))
    for z in (0.325, 0.42):
        piping(m, 0.575, 0.622, (0, -0.05, z), corner=0.05)
    slab(m, [(x, y) for x, y in fillet([(-0.36, -0.33), (0.36, -0.33), (0.36, 0.36), (-0.36, 0.36)], 0.26, 6, closed=True)], 0.142, 0.022, STEEL, r=0.004, seg=1)
    for sx in (-1, 1):
        for y in (-0.24, 0.24):
            m.cyl(0.013, 0.125, (sx * 0.25, y, 0.0625), r2=0.02, n=10, mat="brass")
    m.anchor("seat_anchor", (0, -0.09, SEAT))
    return m


def armchair_b():
    """Lounge chair: bent walnut side frames, slung leather cushion."""
    m = model("armchair_b")
    frame = spline([(-0.34, 0.004), (-0.375, 0.2), (-0.375, 0.42), (-0.31, 0.56), (-0.16, 0.6), (0.06, 0.58), (0.22, 0.48), (0.32, 0.28), (0.40, 0.004)], 4)
    for s in (-1, 1):
        with m.at((s * 0.345, 0, 0)):
            shell(m, frame, 0.05, 0.03, WOOD, e=0.008, nu=1)
            m.box((0.03, 0.71, 0.035), (-s * 0.03, -0.039, 0.335), (-1.8, 0, 0), mat=STEEL, r=0.004)
            for y, z in ((-0.378, 0.346), (0.3, 0.325)):
                bolt(m, (s * 0.026, y, z), "x", 0.013, "brass")
                m.cyl(0.012, 0.05, (-s * 0.02, y, z), AXIS["x"], n=8, mat=STEEL)
    m.tube([(-0.32, -0.27, 0.345), (0.32, -0.27, 0.345)], 0.012, mat=STEEL)
    m.tube([(-0.32, 0.2, 0.33), (0.32, 0.2, 0.33)], 0.012, mat=STEEL)
    side = spline([(-0.36, 0.38), (-0.33, 0.405), (-0.27, 0.415), (-0.02, 0.41), (0.12, 0.41), (0.2, 0.44), (0.25, 0.52), (0.34, 0.75), (0.41, 0.93)], 4)
    P = shell(m, side, 0.60, 0.1, ribs=11, rib=0.013, per=5, e=0.04, cr=0.03, nu=3)
    for x in (-0.2, 0.2):      # steel ribs that carry the cushion
        pts = [P(k / 14, x / 0.3, -0.055) for k in range(1, 14)]
        m.tube([(x, y, z) for _, y, z in pts], 0.011, mat=STEEL)
        m.tube([(x, -0.27, 0.35), (x, 0.2, 0.345)], 0.01, mat=STEEL)
    c = P(0.93, 0, -0.06)
    m.tube([(-0.2, c[1], c[2]), (0.2, c[1], c[2])], 0.011, mat=STEEL)
    # neck roll with straps
    n = P(0.93, 0, 0.055)
    m.lathe([(0, -0.24), (0.035, -0.24), (0.05, -0.225), (0.052, 0), (0.05, 0.225), (0.035, 0.24), (0, 0.24)], n, (0, 90, 0), n=14, mat=HIDE)
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Long table with round ends on two riveted steel trestles."""
    m = model("meeting_table_a")
    slab(m, round_rect(2.8, 1.2, 0.56, 10), TOP, 0.045, r=0.012)
    slab(m, round_rect(2.62, 1.02, 0.48, 8), 0.706, 0.016, STEEL, r=0.003, seg=1)
    for s in (-1, 1):
        x = s * 0.82
        m.box((0.09, 0.86, 0.035), (x, 0, 0.03), mat=STEEL, r=0.006)
        m.box((0.09, 0.8, 0.03), (x, 0, 0.676), mat=STEEL, r=0.005)
        feet(m, [(x, -0.39), (x, 0.39)], 0.03, 0.014)
        for y in (-0.11, 0.11):
            m.box((0.07, 0.07, 0.62), (x, y, 0.355), mat=STEEL, r=0.006)
        for t in (-1, 1):      # diagonal struts
            bar(m, (x, t * 0.13, 0.42), (x, t * 0.34, 0.665), 0.035)
            bar(m, (x, t * 0.13, 0.22), (x, t * 0.34, 0.045), 0.035)
        for z in (0.14, 0.58):
            m.box((0.012, 0.3, 0.09), (x + s * 0.04, 0, z), mat=STEEL, r=0.004)
            for y in (-0.11, 0.11):
                for dz in (-0.022, 0.022):
                    bolt(m, (x + s * 0.049, y, z + dz), "x", 0.009, "brass")
    m.box((1.6, 0.05, 0.1), (0, 0, 0.36), mat=WOOD, r=0.008)
    for s in (-1, 1):
        m.box((0.03, 0.15, 0.13), (s * 0.77, 0, 0.36), mat=STEEL, r=0.004)
    # flush cable flap
    m.box((0.5, 0.13, 0.006), (0, 0, TOP + 0.0005), mat=STEEL, r=0.0025)
    m.box((0.46, 0.012, 0.004), (0, -0.03, TOP + 0.004), mat="brass", r=0.0015)
    chairs = [(x, s * 0.83) for s in (-1, 1) for x in (-0.82, 0, 0.82)] + [(-1.63, 0), (1.63, 0)]
    for i, (x, y) in enumerate(chairs):
        d = (0, -y) if abs(y) > 0.1 else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(d[0], -d[1])))
    surfaces(m, [(-0.82, -0.38, TOP), (0, -0.38, TOP), (0.82, -0.38, TOP), (-0.82, 0.38, TOP), (0, 0.38, TOP), (0.82, 0.38, TOP), (-1.18, 0, TOP), (1.18, 0, TOP), (-0.55, 0, TOP), (0.55, 0, TOP)])
    return m


def meeting_table_b():
    """Round table on a riveted boiler-plate pedestal."""
    m = model("meeting_table_b")
    R = 0.8
    slab(m, circle(R - 0.006, 48), TOP, 0.045, r=0.01)
    ring(m, R, 0.012, 0.708, 0.738, n=48)
    ring(m, 0.62, 0.012, TOP - 0.004, TOP + 0.0015, "brass", n=48)
    m.lathe([(0, 0), (0.43, 0), (0.44, 0.008), (0.44, 0.03), (0.42, 0.04), (0.3, 0.06), (0.2, 0.12), (0.155, 0.22), (0.145, 0.36),
             (0.155, 0.48), (0.2, 0.59), (0.3, 0.66), (0.42, 0.685), (0.46, 0.69), (0.46, 0.7045), (0, 0.7045)], n=32, mat=STEEL)
    for z in (0.22, 0.48):
        ring(m, 0.168, 0.02, z - 0.02, z + 0.02, n=32)
    for k in range(12):
        a = 2 * math.pi * k / 12
        c, s = math.cos(a), math.sin(a)
        m.ball(0.013, (0.37 * c, 0.37 * s, 0.048), n=8, rings=4, mat="brass")
        for z in (0.22, 0.48):
            m.ball(0.009, (0.168 * c, 0.168 * s, z), n=6, rings=4, mat="brass")
    for k in range(6):
        a = math.radians(-90 + 60 * k)
        m.anchor(f"chair_{k + 1}", (1.03 * math.cos(a), 1.03 * math.sin(a), 0), yaw=180 + 60 * k if k < 3 else 60 * k - 180)
        m.anchor(f"surface_{k + 1}", (0.55 * math.cos(a), 0.55 * math.sin(a), TOP))
    m.anchor("surface_7", (0, 0, TOP))
    return m


def coffee_table_a():
    """Factory cart: thick planks on four cast iron wheels."""
    m = model("coffee_table_a")
    w, d, z = 1.2, 0.68, 0.4
    planks(m, w, d, z, 0.055, 4)
    for x in (-0.4, 0.4):      # iron straps over the boards
        m.box((0.05, d + 0.012, 0.006), (x, 0, z + 0.002), mat=STEEL, r=0.002)
        for s in (-1, 1):
            m.box((0.05, 0.008, 0.075), (x, s * (d / 2 + 0.004), z - 0.034), mat=STEEL, r=0.002)
            for y in (0.06, 0.23, 0.31):
                m.cyl(0.009, 0.006, (x, s * y, z + 0.006), n=8, bev=0.003, mat=STEEL)
    for y in (-0.24, 0.24):
        m.box((1.1, 0.06, 0.07), (0, y, 0.31), mat=WOOD, r=0.006)
    for x in (-0.36, 0.36):
        m.tube([(x, -0.32, 0.12), (x, 0.32, 0.12)], 0.013, mat=STEEL)
        for y in (-0.24, 0.24):
            m.box((0.05, 0.05, 0.17), (x, y, 0.19), mat=STEEL, r=0.005)
            m.box((0.16, 0.07, 0.014), (x, y, 0.268), mat=STEEL, r=0.004)
            for dx in (-0.055, 0.055):
                bolt(m, (x + dx, y - math.copysign(0.02, y), 0.26), "z", 0.008, "brass")
        for s in (-1, 1):
            wheel(m, 0.12, 0.034, (x, s * 0.3, 0.12), 6)
            m.cyl(0.012, 0.02, (x, s * 0.332, 0.12), AXIS["y"], n=6, mat="brass")
    for s in (-1, 1):          # end hooks
        m.tube(fillet([(s * 0.6, -0.1, 0.372), (s * 0.645, -0.1, 0.372), (s * 0.645, 0.1, 0.372), (s * 0.6, 0.1, 0.372)], 0.03), 0.009, mat=STEEL)
    surfaces(m, [(-0.22, -0.14, z), (0.2, 0.12, z), (0.02, -0.16, z), (-0.2, 0.18, z), (0.5, -0.1, z), (-0.5, 0.1, z)])
    return m


def coffee_table_b():
    """Round walnut top on a twisted steel wire drum."""
    m = model("coffee_table_b")
    R, z = 0.46, 0.4
    slab(m, circle(R - 0.005, 40), z, 0.038, r=0.008)
    ring(m, R, 0.01, z - 0.034, z - 0.01, n=40)
    m.cyl(0.3, 0.01, (0, 0, z - 0.043), n=28, mat=STEEL)
    for r, y in ((0.31, z - 0.055), (0.33, 0.011)):
        m.tube([(a, b, y) for a, b in circle(r, 32)], 0.011, mat=STEEL, closed=True)
    for k in range(20):
        for tw in (35, -35):
            a, b = 2 * math.pi * k / 20, 2 * math.pi * k / 20 + math.radians(tw)
            q = 0.006 if tw > 0 else -0.004
            m.tube([((0.33 + q) * math.cos(a), (0.33 + q) * math.sin(a), 0.012), ((0.31 + q) * math.cos(b), (0.31 + q) * math.sin(b), z - 0.055)], 0.005, n=6, mat=STEEL)
    surfaces(m, [(-0.2, -0.1, z), (0.2, 0.08, z), (0.02, -0.26, z), (-0.05, 0.24, z), (0, 0, z)])
    return m


def side_table_a():
    """Round tray-top table on a turned pedestal."""
    m = model("side_table_a")
    z = 0.56
    slab(m, circle(0.235, 32), z, 0.024, r=0.004, seg=1)
    ring(m, 0.247, 0.012, z - 0.028, z + 0.014, n=32)
    m.lathe([(0, 0), (0.17, 0), (0.175, 0.008), (0.172, 0.018), (0.08, 0.034), (0.034, 0.06), (0.02, 0.1), (0.018, 0.3), (0.018, 0.44), (0.03, 0.49),
             (0.09, 0.522), (0.13, 0.528), (0.13, 0.536), (0, 0.536)], n=24, mat=STEEL)
    for h in (0.1, 0.3, 0.44):
        m.cyl(0.027, 0.02, (0, 0, h), n=16, bev=0.006, mat="brass")
    surfaces(m, [(0, 0, z), (-0.1, -0.08, z), (0.11, 0.07, z)])
    return m


def side_table_b():
    """Square steel frame with a walnut top and a leather magazine sling."""
    m = model("side_table_b")
    w, z = 0.46, 0.55
    planks(m, w, w, z, 0.032, 3)
    h = w / 2 - 0.02
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.box((0.024, 0.024, z - 0.044), (sx * h, sy * h, (z - 0.032) / 2 + 0.006), mat=STEEL, r=0.004)
            m.cyl(0.016, 0.012, (sx * h, sy * h, 0.006), n=10, mat=STEEL)
        for q in (0.1, z - 0.044):
            m.box((0.02, 2 * h - 0.02, 0.02), (sx * h, 0, q), mat=STEEL, r=0.003)
            m.box((2 * h - 0.02, 0.02, 0.02), (0, sx * h, q), mat=STEEL, r=0.003)
    for s in (-1, 1):
        m.tube([(s * 0.13, -h, 0.42), (s * 0.13, h, 0.42)], 0.009, mat=STEEL)
        m.box((0.014, 0.02, 0.1), (s * 0.13, -h, 0.465), mat=STEEL, r=0.003)
        m.box((0.014, 0.02, 0.1), (s * 0.13, h, 0.465), mat=STEEL, r=0.003)
    # sling: path in the X-Z plane, widened along Y
    with m.at(rot=(0, 0, 90)):
        path = spline([(-0.139, 0.41), (-0.142, 0.425), (-0.13, 0.434), (-0.118, 0.42), (-0.1, 0.27), (-0.05, 0.2), (0.05, 0.2), (0.1, 0.27), (0.118, 0.42), (0.13, 0.434), (0.142, 0.425), (0.139, 0.41)], 3)
        shell(m, path, 0.34, 0.007, e=0.002, nu=1)
    for i, c in enumerate(("#d9d2c0", "#7a3b30", "#33505a")):
        m.box((0.012, 0.27, 0.2), (-0.03 + 0.024 * i, 0.01 * i, 0.313), (0, -6 + 5 * i, 0), mat="paint", col=c, r=0)
    surfaces(m, [(0, 0, z), (-0.12, -0.1, z), (0.12, 0.1, z)])
    return m


# ---------- storage ----------
BOOKS = ("#7a2f2a", "#2f4a5c", "#c9b48a", "#3f5a42", "#a8632f", "#2b2d33", "#d8cfbc", "#5a3a52", "#8c7a3a", "#37434f", "#b5483a", "#6b7d84", "#4b3426", "#93a08c")
PAGES, GILT = "#e9dfc8", "#cfae6a"


def book(m, w, d, h, loc=(0, 0, 0), rot=(0, 0, 0), col=None):
    """24-triangle book: spine to the front (-Y), page block on top, a spine band.
    loc is the front lower left corner."""
    col = col or m.rng.choice(BOOKS)
    c = min(0.004, w * 0.2)
    z1 = h * m.rng.uniform(0.62, 0.8)
    z2 = z1 + h * 0.07
    V = [(x, y, z) for z in (0, h) for x, y in ((0, 0), (w, 0), (w, d), (0, d))]
    V += [(c, c, h), (w - c, c, h), (w - c, d, h), (c, d, h), (0, 0, z1), (w, 0, z1), (0, 0, z2), (w, 0, z2)]
    F = [(0, 1, 13, 12), (14, 15, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 9, 8), (5, 6, 10, 9), (7, 4, 8, 11)]
    with m.at(loc, rot):
        m.add(V, F, "paint", col, jitter=0.08, flat=True)
        m.add(V, [(8, 9, 10, 11)], "paint", PAGES, flat=True)
        band = col if m.rng.random() < 0.5 else m.rng.choice((GILT, "#e4dcc8", "#2b2724"))
        m.add(V, [(12, 13, 15, 14)], "paint", band, flat=True)


def book_row(m, x0, x1, y, z, hmax, depth, lean=True):
    """Fill x0..x1 with standing books; the last few may lean on the others."""
    R = m.rng
    x = x0
    end = x1 - (0.1 if lean else 0)
    while True:
        w = R.uniform(0.02, 0.05)
        if x + w > end:
            break
        book(m, w - 0.001, depth * R.uniform(0.72, 0.95), hmax * R.uniform(0.66, 0.95), (x, y + R.uniform(0, 0.012), z))
        x += w
    if lean:
        a, w, h = R.uniform(9, 14), R.uniform(0.022, 0.034), hmax * 0.8
        # lower left corner stays on the shelf, top leans to the left on the row
        book(m, w, depth * 0.85, h, (x + h * math.sin(math.radians(a)), y + 0.004, z), (0, -a, 0))


def book_stack(m, x, y, z, n, w=0.23, d=0.16):
    """Lying books, spine to the front. Returns the height."""
    for _ in range(n):
        t = m.rng.uniform(0.022, 0.04)
        ww, dd = w * m.rng.uniform(0.85, 1), d * m.rng.uniform(0.88, 1)
        col = m.rng.choice(BOOKS)
        yaw = m.rng.uniform(-5, 5)
        with m.at((x, y + d / 2, z), (0, 0, yaw)):
            for s in (0, 1):   # covers
                m.box((ww, dd, 0.004), (0, 0, 0.002 + s * (t - 0.004)), mat="paint", col=col, r=0)
            m.box((ww, 0.004, t - 0.008), (0, -dd / 2 + 0.002, t / 2), mat="paint", col=col, r=0)
            m.box((ww - 0.012, dd - 0.012, t - 0.008), (0, 0, t / 2), mat="paint", col=PAGES, r=0)
        z += t
    return z


def bookshelf_a():
    """Tall walnut case with steel edges, packed with books and a few objects."""
    m = model("bookshelf_a")
    W, D, H, t = 1.2, 0.34, 2.0, 0.03
    for s in (-1, 1):
        m.box((t, D, H - 0.06), (s * (W - t) / 2, 0, H / 2 + 0.03), mat=WOOD, r=0.004, grain=2)
        for y in (-1, 1):
            m.box((0.012, 0.03, H), (s * (W / 2 + 0.005), y * (D / 2 - 0.013), H / 2), mat=STEEL, r=0.003)
        for z in (0.12, 0.72, 1.32, 1.9):
            bolt(m, (s * (W / 2 + 0.012), -D / 2 + 0.013, z), "x", 0.007, "brass")
    iw = W - 2 * t
    m.box((iw, 0.012, H - 0.1), (0, D / 2 - 0.01, H / 2 + 0.03), mat=WOOD, r=0, grain=2)
    m.box((W + 0.04, D + 0.02, 0.035), (0, 0, H + 0.0175), mat=WOOD, r=0.006, seg=2)
    m.box((iw, D - 0.05, 0.06), (0, 0.01, 0.045), mat=STEEL, r=0.004)
    levels = [0.09, 0.50, 0.90, 1.28, 1.65]
    for z in levels:
        m.box((iw, D - 0.02, 0.026), (0, -0.004, z - 0.013), mat=WOOD, r=0.003, grain=0)
        m.box((iw, 0.006, 0.02), (0, -D / 2 + 0.003, z - 0.013), mat=STEEL, r=0.002)
    y, x0, dp = -0.135, -iw / 2 + 0.006, 0.25
    x1 = -x0
    # bottom: big books and a storage box
    book_row(m, x0, 0.1, y, levels[0], 0.35, dp)
    storage_box(m, (0.36, 0, levels[0]), "#4a5a55")
    # second: full row
    book_row(m, x0, -0.12, y, levels[1], 0.32, dp)
    top = book_stack(m, 0.03, y, levels[1], 5)
    m.lathe([(0, 0), (0.03, 0), (0.05, 0.03), (0.048, 0.06), (0.02, 0.09), (0.024, 0.105), (0.018, 0.105), (0, 0.09)], (0.03, y + 0.09, top), n=14, mat="paint", col="#b98a56")
    book_row(m, 0.17, x1, y, levels[1], 0.30, dp, lean=False)
    # third: globe between two groups
    book_row(m, x0, -0.2, y, levels[2], 0.29, dp, lean=False)
    globe(m, (-0.07, -0.01, levels[2]))
    book_row(m, 0.08, x1, y, levels[2], 0.31, dp)
    # fourth
    frame(m, (-0.42, -0.02, levels[3]))
    book_row(m, -0.27, 0.3, y, levels[3], 0.28, dp)
    m.lathe([(0, 0), (0.045, 0), (0.07, 0.06), (0.065, 0.12), (0.03, 0.17), (0.028, 0.2), (0.036, 0.215), (0.03, 0.215), (0, 0.19)], (0.44, -0.01, levels[3]), n=16, mat="paint", col="#3f6f78")
    # fifth
    book_row(m, x0, -0.15, y, levels[4], 0.27, dp)
    book_stack(m, 0.02, y, levels[4], 3)
    book_row(m, 0.2, x1, y, levels[4], 0.26, dp, lean=False)
    surfaces(m, [(-0.4, 0, H + 0.035), (0, 0, H + 0.035), (0.4, 0, H + 0.035)])
    return m


def storage_box(m, loc, col):
    with m.at(loc):
        m.box((0.34, 0.25, 0.2), (0, 0, 0.1), mat="paint", col=col, r=0.006)
        m.box((0.356, 0.266, 0.055), (0, 0, 0.215), mat="paint", col=col, r=0.006)
        m.box((0.09, 0.004, 0.045), (0, -0.126, 0.11), mat="brass", r=0.0015)
        m.box((0.072, 0.004, 0.03), (0, -0.1275, 0.11), mat="paint", col="#efe7d4", r=0)


def globe(m, loc):
    with m.at(loc):
        m.cyl(0.05, 0.014, (0, 0, 0.007), n=16, mat=WOOD)
        m.cyl(0.007, 0.05, (0, 0, 0.035), n=8, mat="brass")
        m.ball(0.075, (0, 0, 0.145), (0, 23, 0), n=16, rings=10, mat="paint", col="#4f7f86")
        arc = [(0.086 * math.cos(math.radians(a)), 0, 0.145 + 0.086 * math.sin(math.radians(a))) for a in range(-110, 75, 14)]
        m.tube(arc, 0.004, n=6, mat="brass")


def frame(m, loc):
    """Small standing picture."""
    with m.at(loc, (-8, 0, 0)):
        m.box((0.18, 0.016, 0.24), (0, 0, 0.121), mat=STEEL, r=0.004)
        m.box((0.148, 0.004, 0.208), (0, -0.0085, 0.121), mat="paint", col="#efe8da", r=0)
        m.box((0.08, 0.004, 0.08), (0.01, -0.0105, 0.145), mat="paint", col="#c06a3a", r=0)
        m.box((0.1, 0.004, 0.045), (0, -0.0105, 0.065), mat="paint", col="#3c5a5c", r=0)


def bookshelf_b():
    """Open pipe rack with walnut boards; most of it is free for the app."""
    m = model("bookshelf_b")
    X, Y, H = 0.6, 0.13, 1.95
    levels = [0.2, 0.62, 1.04, 1.46, 1.84]
    for sx in (-1, 1):
        for y in (-Y, Y):
            m.tube([(sx * X, y, 0.0), (sx * X, y, H)], 0.016, n=10, mat=STEEL)
            flange(m, (sx * X, y, 0.005), r=0.042)
            for z in levels:
                collar(m, (sx * X, y, z - 0.052), r=0.024, h=0.032)
            m.ball(0.019, (sx * X, y, H), n=10, rings=6, mat="brass")
        for z in levels:
            m.tube([(sx * X, -Y, z - 0.052), (sx * X, Y, z - 0.052)], 0.012, mat=STEEL)
    for z in levels:
        # boards rest on the cross pipes and are notched around the posts
        q = [(0.58, -0.165), (0.58, -0.11), (0.68, -0.11), (0.68, 0.11), (0.58, 0.11), (0.58, 0.165)]
        m.prism([*q, *((-x, -y) for x, y in q)], 0.036, (0, 0, z - 0.04), mat=WOOD, r=0.005, jitter=0.08, grain=0)
    for s, o in ((-1, 0.0), (1, 0.012)):
        m.tube([(s * 0.6, 0.173 + o, 0.69), (-s * 0.6, 0.173 + o, 1.37)], 0.006, n=6, mat=STEEL)
        for x, z in ((s * 0.6, 0.69), (-s * 0.6, 1.37)):      # clamps on the posts
            m.cyl(0.011, 0.06, (x, 0.161, z), AXIS["y"], n=8, mat=STEEL)
    m.cyl(0.03, 0.03, (0, 0.18, 1.03), AXIS["y"], n=14, mat=STEEL)
    z0 = [z - 0.004 for z in levels]
    book_row(m, -0.55, -0.12, -0.1, z0[1], 0.3, 0.2)
    top = book_stack(m, 0.3, -0.09, z0[3], 3)
    m.lathe([(0, 0), (0.035, 0), (0.055, 0.035), (0.05, 0.08), (0.03, 0.1), (0.026, 0.1), (0, 0.06)], (0.3, -0.01, top), n=14, mat="paint", col="#c7b89c")
    storage_box(m, (-0.3, 0, z0[0]), "#6a4630")
    free = [(0.1, 0), (0.42, 0), (0.1, 1), (0.42, 1), (-0.42, 2), (0, 2), (0.42, 2), (-0.42, 3), (-0.05, 3), (-0.42, 4), (0, 4), (0.42, 4)]
    surfaces(m, [(x, 0, z0[i]) for x, i in free])
    return m


def cabinet_a():
    """Low sideboard: reeded walnut doors, leather-faced drawers, steel frame."""
    m = model("cabinet_a")
    W, D, z0, z1 = 1.6, 0.46, 0.18, 0.8
    m.box((W + 0.03, D + 0.02, 0.034), (0, 0, z1 - 0.017), mat=WOOD, r=0.007, seg=2)
    m.box((W, D - 0.03, z1 - z0 - 0.034), (0, 0.01, (z0 + z1 - 0.034) / 2), mat=WOOD, r=0.004)
    front, zc, h = -D / 2 + 0.026, (z0 + z1 - 0.034) / 2, z1 - z0 - 0.034
    # steel frame around the front openings
    for x in (-W / 2 + 0.01, -0.27, 0.27, W / 2 - 0.01):
        m.box((0.022, 0.026, h), (x, front - 0.012, zc), mat=STEEL, r=0.003)
    for z in (z0 + 0.012, z1 - 0.046):
        for x, w in ((-0.53, 0.5), (0, 0.518), (0.53, 0.5)):
            m.box((w - 0.004, 0.024, 0.022), (x, front - 0.011, z), mat=STEEL, r=0.003)
    for s in (-1, 1):          # doors
        x, w = s * 0.53, 0.488
        n = 13
        for i in range(n):
            m.box((w / n - 0.003, 0.024, h - 0.05), (x - w / 2 + w / n * (i + 0.5), front - 0.008, zc), mat=WOOD, r=0.011, jitter=0.06)
        bar_handle(m, (s * 0.31, front - 0.018, zc), 0.2, upright=True)
    dh = (h - 0.05) / 3
    for i in range(3):
        z = z0 + 0.026 + dh * (i + 0.5)
        pad(m, (0.505, dh - 0.008, 0.026), (0, front - 0.008, z), (90, 0, 0), r=0.008, crown=0.003, rs=1)
        bar_handle(m, (0, front - 0.02, z), 0.18)
    # base
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.08)
        m.tube(fillet([(x, -0.17, z0 - 0.02), (x, -0.17, 0.014), (x, 0.17, 0.014), (x, 0.17, z0 - 0.02)], 0.035), 0.014, mat=STEEL)
        m.box((0.04, D - 0.06, 0.02), (x, 0, z0 - 0.01), mat=STEEL, r=0.003)
    for y in (-0.17, 0.17):
        m.box((W - 0.2, 0.025, 0.02), (0, y, z0 - 0.0101), mat=STEEL, r=0.003)
    surfaces(m, [(x, 0, z1) for x in (-0.6, -0.3, 0, 0.3, 0.6)])
    return m


def cabinet_b():
    """Steel factory locker, two doors with vents, walnut top."""
    m = model("cabinet_b")
    W, D, H = 0.96, 0.46, 1.2
    m.box((W, D, H - 0.14), (0, 0, 0.1 + (H - 0.14) / 2), mat=STEEL, r=0.012, seg=2)
    m.box((W + 0.03, D + 0.03, 0.04), (0, 0, H - 0.02), mat=WOOD, r=0.008, seg=2)
    for sx in (-1, 1):
        for y in (-0.17, 0.17):
            m.cyl(0.02, 0.1, (sx * 0.41, y, 0.05), r2=0.03, n=10, mat=STEEL)
        m.box((0.008, D - 0.1, H - 0.3), (sx * W / 2, 0, 0.62), mat=STEEL, r=0.003)
    f = -D / 2
    for s in (-1, 1):
        x = s * 0.232
        m.box((0.452, 0.022, 1.02), (x, f - 0.008, 0.63), mat=STEEL, r=0.007, seg=2)
        m.box((0.33, 0.01, 0.42), (x, f - 0.019, 0.42), mat=WOOD, r=0.004, grain=2)
        for k in range(6):     # louvres
            m.box((0.26, 0.016, 0.02), (x, f - 0.021, 0.86 + 0.034 * k), (-32, 0, 0), mat=STEEL, r=0.003)
        m.box((0.1, 0.006, 0.05), (x, f - 0.021, 0.745), mat="brass", r=0.002)
        m.box((0.078, 0.005, 0.03), (x, f - 0.0225, 0.745), mat="paint", col="#efe7d4", r=0)
        bar_handle(m, (s * 0.035, f - 0.019, 0.66), 0.18, upright=True)
        for z in (0.24, 1.02):
            m.cyl(0.011, 0.07, (s * 0.462, f - 0.014, z), n=8, mat="brass")
    for sx in (-1, 1):
        for z in (0.14, 0.62, 1.1):
            m.ball(0.008, (sx * W / 2, f + 0.03, z), n=6, rings=4, mat=STEEL)
    surfaces(m, [(-0.32, 0, H), (0, 0, H), (0.32, 0, H)])
    return m


# ---------- lamps ----------
def dome(m, r, h, loc, rot=(0, 0, 0), mat=STEEL, n=24):
    """Metal reflector, open below; loc is the middle of the opening."""
    out = [(r * math.cos(a), h * math.sin(a)) for a in (math.radians(v) for v in (0, 14, 30, 46, 62, 76))]
    ins = [(x * 0.96, y * 0.93) for x, y in out[::-1]]
    top = [(r * 0.16, h), (r * 0.16, h * 1.2), (r * 0.1, h * 1.28), (0, h * 1.28)]
    m.lathe([(0, ins[0][1]), *ins, (r * 1.02, -0.004), (r * 1.02, 0.004), *out, *top], loc, rot, n=n, mat=mat)


def bulb(m, r, loc, rot=(0, 0, 0)):
    m.ball(r, loc, rot, n=14, rings=8, mat="bulb", scale=(1, 1, 1.15), jitter=0)


def floor_lamp_a():
    """Arc lamp with a brass dome."""
    m = model("floor_lamp_a")
    bx = -0.42
    m.lathe([(0, 0), (0.17, 0), (0.178, 0.008), (0.178, 0.03), (0.16, 0.042), (0.04, 0.048), (0.026, 0.07), (0.022, 0.12), (0, 0.12)], (bx, 0, 0), n=28, mat=STEEL)
    path = spline([(bx, 0, 0.1), (bx, 0, 0.6), (bx + 0.005, 0, 1.15), (bx + 0.08, 0, 1.55), (bx + 0.30, 0, 1.84), (bx + 0.58, 0, 1.87), (bx + 0.78, 0, 1.70)], 5)
    m.tube([p[:] for p in path], 0.012, n=10, mat="brass")
    m.cyl(0.02, 0.05, (bx + 0.001, 0, 0.62), n=12, mat=STEEL)
    m.cyl(0.02, 0.04, (bx + 0.003, 0, 1.1), n=12, mat=STEEL)
    end = path[-1]
    m.tube([end[:], (end.x + 0.01, 0, 1.6)], 0.006, mat=STEEL)
    m.cyl(0.018, 0.035, (end.x, 0, 1.70), n=12, mat=STEEL)
    dome(m, 0.17, 0.13, (end.x + 0.01, 0, 1.44), mat="brass")
    bulb(m, 0.05, (end.x + 0.01, 0, 1.465))
    m.anchor("light_anchor", (end.x + 0.01, 0, 1.43))
    return m


def floor_lamp_b():
    """Walnut tripod with a linen drum shade."""
    m = model("floor_lamp_b")
    for k in range(3):
        with m.at(rot=(0, 0, 120 * k)):
            a, b = Vector((0, -0.29, 0.026)), Vector((0, -0.035, 1.12))
            bar(m, a, b, 0.034, 0.024, WOOD, r=0.007)
            c = a.lerp(b, 0.42)
            m.tube([(0, c.y, c.z), (0, 0, c.z - 0.02)], 0.005, n=6, mat=STEEL)
            m.cyl(0.016, 0.034, (0, -0.2925, 0.017), n=10, mat="brass")
            bolt(m, (0, -0.057, 1.09), "y", 0.011, "brass")
    m.cyl(0.02, 0.03, (0, 0, 0.462), n=12, mat="brass")
    m.lathe([(0, 1.06), (0.045, 1.06), (0.055, 1.08), (0.055, 1.12), (0.03, 1.15), (0.012, 1.16), (0.012, 1.3), (0, 1.3)], n=18, mat=STEEL)
    z0, z1, r0, r1 = 1.24, 1.56, 0.24, 0.19
    m.lathe([(r0 - 0.005, z0), (r0, z0), (r1, z1), (r1 - 0.005, z1), (r0 - 0.005, z0)], n=32, mat="shade", jitter=0)
    ring(m, r0 + 0.003, 0.01, z0 - 0.004, z0 + 0.008, "brass")
    ring(m, r1 + 0.003, 0.01, z1 - 0.008, z1 + 0.004, "brass")
    for k in range(3):
        a = 2 * math.pi * k / 3
        m.tube([(0.01 * math.cos(a), 0.01 * math.sin(a), 1.29), ((r0 - 0.012) * math.cos(a), (r0 - 0.012) * math.sin(a), 1.265)], 0.003, n=5, mat=STEEL)
    bulb(m, 0.05, (0, 0, 1.36))
    m.anchor("light_anchor", (0, 0, 1.36))
    return m


def desk_lamp_a():
    """Spring-arm work lamp."""
    m = model("desk_lamp_a", ("desk",))
    m.lathe([(0, 0), (0.085, 0), (0.09, 0.006), (0.088, 0.018), (0.03, 0.026), (0.016, 0.034), (0.014, 0.06), (0, 0.06)], n=24, mat=STEEL)
    A, B, C = Vector((0, 0, 0.06)), Vector((0, 0.13, 0.265)), Vector((0, -0.1, 0.43))
    for p, q in ((A, B), (B, C)):
        for s in (-1, 1):
            m.tube([(s * 0.011, p.y, p.z), (s * 0.011, q.y, q.z)], 0.0045, mat=STEEL)
        a, b = p.lerp(q, 0.14), p.lerp(q, 0.5)      # spring
        n = 22
        m.tube([a.lerp(b, k / n)[:] for k in range(n + 1)], [0.0045 + 0.0022 * (k % 2) for k in range(n + 1)], n=6, mat="chrome")
        m.tube([b[:], p.lerp(q, 0.9)[:]], 0.002, n=5, mat="chrome")
    for p in (A, B, C):
        m.cyl(0.015, 0.034, p, AXIS["x"], n=12, mat="brass")
    tilt = (-24, 0, 0)
    with m.at(C, tilt):
        m.tube([(0, 0, 0), (0, -0.035, -0.012)], 0.007, mat=STEEL)
        dome(m, 0.075, 0.075, (0, -0.05, -0.108))
        bulb(m, 0.026, (0, -0.05, -0.088))
        m.anchor("light_anchor", (0, -0.05, -0.115))
    return m


def desk_lamp_b():
    """Pipe lamp: bare filament bulb in a wire cage on a walnut block."""
    m = model("desk_lamp_b", ("desk",))
    m.box((0.17, 0.15, 0.04), (0, 0, 0.02), mat=WOOD, r=0.008, seg=2)
    flange(m, (0, 0.03, 0.044), r=0.034)
    for k in range(4):
        a = math.pi / 4 + math.pi / 2 * k
        m.cyl(0.004, 0.004, (0.025 * math.cos(a), 0.03 + 0.025 * math.sin(a), 0.05), n=6, bev=0.001, mat="brass")
    m.tube(fillet([(0, 0.03, 0.045), (0, 0.03, 0.36), (0, -0.075, 0.36), (0, -0.075, 0.315)], 0.03), 0.011, mat=STEEL)
    for loc, ax in (((0, 0.03, 0.06), "z"), ((0, 0.03, 0.315), "z"), ((0, -0.02, 0.36), "y")):
        collar(m, loc, ax, 0.016, 0.022)
    m.tube([(0, 0.03, 0.16), (0.03, 0.03, 0.16)], 0.006, mat="brass")      # tap as switch
    m.tube([(0.03, 0.03, 0.142), (0.03, 0.03, 0.178)], 0.0055, mat="brass")
    c = -0.075
    m.cyl(0.02, 0.045, (0, c, 0.30), n=14, bev=0.006, mat="brass")
    m.lathe([(0, 0.155), (0.018, 0.16), (0.031, 0.18), (0.033, 0.2), (0.026, 0.23), (0.014, 0.262), (0.013, 0.28), (0, 0.28)], (0, c, 0), n=14, mat="bulb", jitter=0)
    prof = [(0.021, 0.283), (0.04, 0.255), (0.05, 0.2), (0.042, 0.155), (0.02, 0.133), (0.0, 0.128)]
    for k in range(6):
        a = math.pi / 3 * k
        m.tube([(r * math.cos(a), c + r * math.sin(a), z) for r, z in prof], 0.0022, n=5, mat=STEEL)
    for r, z in ((0.05, 0.2), (0.042, 0.155)):
        m.tube([(x, c + y, z) for x, y in circle(r, 18)], 0.0022, n=5, mat=STEEL, closed=True)
    m.anchor("light_anchor", (0, c, 0.2))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/industrial_loft/industrial_loft.glb": models}
