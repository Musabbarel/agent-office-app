"""Architecture kit: walls in five materials, windows, glass, floors, stairs, surroundings.

Everything snaps to 0.5 m. Walls are 3.6 m high, 0.3 m thick and centred on their
line; the room side faces the front (-Y in Blender, +Z in glTF).
Chain brick_straight_a, _b, _c, _a ... so the brick colours run on for 1.5 m.
The corner replaces the first 0.5 m of both walls that meet at its origin.
"""
import math
import random

from kit import Model, lathe_blob, mat

H, T = 3.6, 0.3
MATS = {
    "brick": mat("#ffffff", "brick", (1.5, 1.2), nrm=1.2),
    "coping": mat("#2a2d38", "metal", 1.0, metal=0.5),
    "skirting": mat("#1f1d1f", "plaster", 1.0),
    "sill": mat("#d8c6ae", "plaster", 0.7),
    "frame": mat("#1b1c20", "metal", 1.0, metal=0.6),
    "concrete": mat("#ffffff", "concrete", 3.0, rough=0.95),
    "plaster": mat("#e6d9c4", "plaster", 1.0, nrm=1.5),
    "cast": mat("#a8a29a", "plaster", 1.0, nrm=1.8),
    "planks": mat("#ffffff", "planks", 1.5),
    "wood_frame": mat("#9a6238", "wood", 1.0),
    "herringbone": mat("#ffffff", "herringbone", 1.0),
}


def model(name, typ, placement=("floor",)):
    return Model(name, typ, list(placement), None, MATS)


def bricks(m, pts, z0, z1, skip=(), top=False, bottom=False, u0=0.0, mat="brick"):
    """Vertical brick prism over a counter-clockwise footprint, bricks in bond."""
    tile = m.mats[mat]["tile"]
    tu, tv = tile if isinstance(tile, tuple) else (tile, tile)
    V, F, uv = [], [], []
    for i, a in enumerate(pts):
        b = pts[(i + 1) % len(pts)]
        if i in skip:
            continue
        ax = 0 if abs(b[0] - a[0]) >= abs(b[1] - a[1]) else 1
        k = len(V)
        V += [(*a, z0), (*b, z0), (*b, z1), (*a, z1)]
        F.append((k, k + 1, k + 2, k + 3))
        ua, ub = (a[ax] + u0) / tu, (b[ax] + u0) / tu
        uv.append([(ua, z0 / tv), (ub, z0 / tv), (ub, z1 / tv), (ua, z1 / tv)])
    for on, z in ((top, z1), (bottom, z0)):
        if on:
            k = len(V)
            V += [(*p, z) for p in pts]
            f, u = list(range(k, k + len(pts))), [((p[0] + u0) / tu, p[1] / tv) for p in pts]
            F.append(f if z == z1 else f[::-1])
            uv.append(u if z == z1 else u[::-1])
    m.add(V, F, mat, None, uv, jitter=0)


# Wall finishes: base material and the slots an app may recolour
PANEL = {**MATS, "primary": mat("#9c6b43", "wood", 1.0)}
PAINT = {**MATS, "primary": mat("#5d7a6c", "plaster", 1.0), "secondary": mat("#ece4d4", "plaster", 1.0)}
CARPET = {**MATS, "primary": mat("#7d7f8c", "fabric", 0.25, nrm=1.3)}
TILES = {**MATS, "primary": mat("#d9c9b2", "tiles", 1.0)}
FINISH = {"plaster": (MATS, "plaster"), "concrete": (MATS, "cast"), "wood_panel": (PANEL, "primary"), "painted": (PAINT, "secondary")}


def dress(m, kind, x0, x1, z0, z1):
    """Room-side detail for one rectangle of wall (front plane at y = -T/2)."""
    y, w, c = -T / 2, x1 - x0, (x0 + x1) / 2
    if kind == "wood_panel":
        n = max(1, round(w / 0.125))
        b = w / n
        for i in range(n):
            m.box((b - 0.007, 0.018, z1 - z0), (x0 + b * (i + 0.5), y - 0.007, (z0 + z1) / 2), mat="primary", r=0.004, jitter=0.07, grain=2)
    elif kind == "painted":
        lo, hi = max(z0, 0.1), min(z1, 1.12)
        if hi - lo > 0.05:
            m.box((w, 0.012, hi - lo), (c, y - 0.005, (lo + hi) / 2), mat="primary", r=0, jitter=0)
        if z0 < 1.14 < z1:
            m.box((w, 0.034, 0.045), (c, y - 0.015, 1.14), mat="paint", col="#e2d8c6", r=0, jitter=0)
    elif kind == "concrete":
        for z in (1.2, 2.4):
            if z0 < z < z1:
                m.box((w, 0.004, 0.012), (c, y - 0.001, z), mat="paint", col="#6f6a63", r=0, jitter=0)
        if w >= 0.24:
            for z in (0.6, 1.8, 3.0):
                if z0 + 0.05 < z < z1 - 0.05:
                    m.cyl(0.016, 0.006, (c, y - 0.001, z), (90, 0, 0), n=10, bev=0.001, mat="paint", col="#5d5852", jitter=0)
    elif kind == "plaster" and z0 < 2.75 < z1:
        m.box((w, 0.022, 0.05), (c, y - 0.01, 2.75), mat="paint", col="#cdbfa8", r=0, jitter=0)


def wall_set(kind):
    """straight a + b (chain a, b, a ...), corner, end a + b, window, door."""
    mats, base = FINISH[kind]
    skirts = {"plaster": "#6b4a32", "concrete": "#3a3836", "wood_panel": "#4a2f1e", "painted": "#ece4d4"}

    def new(part, typ, v="a"):
        return Model(f"{kind}_{part}_{v}", typ, ["floor"], None, mats)

    def mass(m, pts, z0, z1, **kw):
        bricks(m, pts, z0, z1, mat=base, **kw)

    def finish(m, x0, x1, skirt=True):
        trim(m, x0, x1, skirt, skirts[kind])

    out = []
    for v, off in (("a", 0), ("b", 0.5)):
        m = new("straight", "wall", v)
        mass(m, rect(-0.25, 0.25), 0, H, skip=(1, 3), u0=0.25 + off)
        dress(m, kind, -0.25, 0.25, 0, H)
        finish(m, -0.25, 0.25)
        out.append(m)
    m = new("corner", "wall_corner")
    corner_mass(m, mass, skirts[kind], lambda: dress(m, kind, T / 2, 0.5, 0, H))
    out.append(m)
    for v in "ab":
        m = new("end", "wall_end", v)
        end_mass(m, v, mass, skirts[kind])
        dress(m, kind, -0.25 + (0.012 if v == "b" else 0), 0.25 - (0.012 if v == "a" else 0), 0, H)
        out.append(m)
    m = new("window", "wall_window")
    window_mass(m, mass, finish, lambda *r: dress(m, kind, *r))
    out.append(m)
    m = new("door", "wall_door")
    door_mass(m, mass, finish, lambda *r: dress(m, kind, *r), skirts[kind])
    out.append(m)
    return out


def rect(x0, x1, y0=-T / 2, y1=T / 2):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def skirting(col):
    return dict(mat="paint", col=col) if col else dict(mat="skirting")


def trim(m, x0, x1, skirt=True, col=None):
    w, c = x1 - x0, (x0 + x1) / 2
    m.box((w, T + 0.08, 0.07), (c, 0, H + 0.035), mat="coping", r=0, jitter=0)
    if skirt:
        m.box((w, 0.022, 0.13), (c, -T / 2 - 0.011, 0.065), r=0, jitter=0, **skirting(col))
        m.box((w, 0.012, 0.02), (c, -T / 2 - 0.006, 0.14), r=0, jitter=0, **skirting(col))


def straight(v, off):
    m = model(f"brick_straight_{v}", "wall")
    bricks(m, rect(-0.25, 0.25), 0, H, skip=(1, 3), u0=0.25 + off)
    trim(m, -0.25, 0.25)
    return m


def end(v="a"):
    """Finished wall end: a closes the +X side, b the -X side."""
    m = model(f"brick_end_{v}", "wall_end")
    end_mass(m, v, bricks)
    return m


def end_mass(m, v, bricks, col=None):
    c, t = 0.012, T / 2
    if v == "b":
        bricks(m, [(-0.25, t - c), (-0.25, -t + c), (-0.25 + c, -t), (0.25, -t), (0.25, t), (-0.25 + c, t)], 0, H, skip=(3,), u0=0.25)
        trim(m, -0.25, 0.25, col=col)
        m.box((0.022, T + 0.044, 0.13), (-0.261, 0, 0.065), r=0.004, **skirting(col))
        return
    bricks(m, [(-0.25, -t), (0.25 - c, -t), (0.25, -t + c), (0.25, t - c), (0.25 - c, t), (-0.25, t)], 0, H, skip=(5,), u0=0.25)
    trim(m, -0.25, 0.25, col=col)
    m.box((0.022, T + 0.044, 0.13), (0.261, 0, 0.065), r=0.004, **skirting(col))


def corner():
    """Origin on the crossing of both wall lines; arms run to +X and to the front."""
    m = model("brick_corner_a", "wall_corner")
    corner_mass(m, bricks)
    return m


def corner_mass(m, bricks, col=None, dress=None):
    t, L, c = T / 2, 0.5, 0.012
    pts = [(-t, -L), (t, -L), (t, -t), (L, -t), (L, t), (-t + c, t), (-t, t - c)]
    bricks(m, pts, 0, H, skip=(0, 3), u0=0.0)
    o = t + 0.04
    m.prism([(-o, -L), (o, -L), (o, -o), (L, -o), (L, o), (-o, o)], 0.07, (0, 0, H), mat="coping", r=0, jitter=0)
    s = 0.022
    m.box((L - t, s, 0.13), ((L + t) / 2, -t - s / 2, 0.065), r=0, jitter=0, **skirting(col))
    m.box((s, L - t, 0.13), (t + s / 2, -(L + t) / 2, 0.065), r=0, jitter=0, **skirting(col))
    if dress:
        dress()
        with m.at(rot=(0, 0, 90)):            # the arm to the front: mirror image of the first
            with m.at(scale=(-1, 1, 1)):
                dress()


def window_wall():
    m = model("brick_window_a", "wall_window")
    window_mass(m, bricks, trim)
    return m


def window_mass(m, bricks, trim, dress=lambda *r: None):
    w, z0, z1 = 0.75, 0.7, 3.2
    for a, b, sk in ((-1, -w, (3,)), (w, 1, (1,))):
        bricks(m, rect(a, b), z0, z1, skip=sk, u0=1.0)
    bricks(m, rect(-1, 1), 0, z0, skip=(1, 3), top=True, u0=1.0)
    bricks(m, rect(-1, 1), z1, H, skip=(1, 3), bottom=True, u0=1.0)
    trim(m, -1, 1)
    m.box((1.66, 0.44, 0.06), (0, -0.07, z0 + 0.03), mat="sill", r=0.012, seg=2)
    m.box((1.62, 0.012, 0.1), (0, -T / 2 - 0.006, z1 + 0.05), mat="frame", r=0.004)
    m.anchor("window_anchor", (0, 0.06, z0 + 0.06))
    for i, x in enumerate((-0.5, 0, 0.5)):
        m.anchor(f"surface_{i + 1}", (x, -0.14, z0 + 0.06))
    for r in ((-1, -w, z0, z1), (w, 1, z0, z1), (-1, 1, 0, z0), (-1, 1, z1, H)):
        dress(*r)


def loft_window():
    """Fits the opening of the window wall: 1.5 x 2.44 m, origin at the underside."""
    m = model("loft_grid_a", "window", ("wall",))
    w, h = 1.5, 2.44
    for x in (-w / 2 + 0.03, w / 2 - 0.03):
        m.box((0.06, 0.09, h), (x, 0, h / 2), mat="frame")
    for z in (0.03, h - 0.03):
        m.box((w - 0.12, 0.09, 0.06), (0, 0, z), mat="frame")
    for i in (1, 2, 3):
        m.box((0.028, 0.05, h - 0.12), (-w / 2 + w * i / 4, 0, h / 2), mat="frame", r=0.004)
    for i in range(1, 6):
        m.box((w - 0.12, 0.044, 0.026), (0, 0, h * i / 6), mat="frame", r=0.004)
    m.box((0.02, 0.05, 0.12), (0.06, -0.045, h * 0.42), mat="brass")
    m.box((w - 0.1, 0.008, h - 0.1), (0, 0, h / 2), mat="glass", r=0)
    return m


def door_wall():
    m = model("brick_door_a", "wall_door")
    door_mass(m, bricks, trim)
    return m


def door_mass(m, bricks, trim, dress=lambda *r: None, col=None):
    w, z1 = 0.5, 2.2
    for a, b, sk in ((-0.75, -w, (3,)), (w, 0.75, (1,))):
        bricks(m, rect(a, b), 0, z1, skip=sk, u0=0.75)
        m.box((b - a, 0.022, 0.13), ((a + b) / 2, -T / 2 - 0.011, 0.065), r=0, jitter=0, **skirting(col))
        dress(a, b, 0, z1)
    dress(-0.75, 0.75, z1, H)
    bricks(m, rect(-0.75, 0.75), z1, H, skip=(1, 3), bottom=True, u0=0.75)
    trim(m, -0.75, 0.75, skirt=False)
    for s in (-1, 1):
        m.box((0.05, T + 0.03, z1), (s * (w - 0.025), 0, z1 / 2), mat="frame")
    m.box((2 * w - 0.1, T + 0.03, 0.05), (0, 0, z1 - 0.025), mat="frame")
    door_leaf(m, 0.9, z1 - 0.06, -0.45)
    m.anchor("door_anchor", (0, 0, 0))


def door_leaf(m, w, h, x0, frame="frame"):
    m.moving("door", (x0, 0, 0))
    for x in (x0 + 0.035, x0 + w - 0.035):
        m.box((0.066, 0.045, h - 0.01), (x, 0, h / 2 + 0.005), mat=frame)
    for z, t in ((0.12, 0.22), (1.0, 0.05), (h - 0.04, 0.07)):
        m.box((w - 0.13, 0.042, t), (x0 + w / 2, 0, z), mat=frame)
    m.box((w - 0.12, 0.008, h - 0.25), (x0 + w / 2, 0, h / 2 + 0.08), mat="glass", r=0)
    for y in (-0.05, 0.05):
        m.tube([(x0 + w - 0.09, y * 0.4, 0.9), (x0 + w - 0.09, y, 0.9), (x0 + w - 0.09, y, 1.25), (x0 + w - 0.09, y * 0.4, 1.25)], 0.009, mat="brass", n=6)
    m.moving("mesh", (0, 0, 0))


GH = 2.5


def glass_panel(kind="dark", frame="frame"):
    m = model(f"{kind}_panel_a", "glass_wall")
    m.box((0.5, 0.06, 0.06), (0, 0, GH - 0.03), mat=frame, r=0, jitter=0)
    m.box((0.5, 0.06, 0.08), (0, 0, 0.04), mat=frame, r=0, jitter=0)
    m.box((0.036, 0.05, GH - 0.1), (-0.232, 0, GH / 2), mat=frame, r=0.004)
    m.box((0.5, 0.01, GH - 0.12), (0, 0, GH / 2), mat="glass", r=0, jitter=0)
    return m


def glass_corner(kind="dark", frame="frame"):
    m = model(f"{kind}_corner_a", "glass_corner")
    m.box((0.08, 0.08, GH), (0, 0, GH / 2), mat=frame, r=0.006)
    return m


def glass_door(kind="dark", frame="frame"):
    m = model(f"{kind}_door_a", "glass_door")
    for s in (-1, 1):
        m.box((0.05, 0.07, GH), (s * 0.475, 0, GH / 2), mat=frame)
    m.box((0.9, 0.06, 0.06), (0, 0, GH - 0.03), mat=frame, r=0, jitter=0)
    door_leaf(m, 0.89, GH - 0.07, -0.445, frame)
    m.anchor("door_anchor", (0, 0, 0))
    return m


def floor(name, material, tile, off=(0, 0), mats=MATS):
    m = Model(name, "floor", ["floor"], None, mats)
    m.box((1, 1, 0.1), (0, 0, -0.051), mat=material, r=0, jitter=0)
    u, v = off
    P = [(0, 0), (1, 0), (1, 1), (0, 1)]
    m.add([(x - 0.5, y - 0.5, 0) for x, y in P], [(0, 1, 2, 3)], material, None,
          [[((x + u) / tile, (y + v) / tile) for x, y in P]], jitter=0)
    return m


def tall_window():
    """One tall fixed pane over a low vent, slim frame."""
    m = model("tall_plain_a", "window", ("wall",))
    window_frame(m, 1.5, 2.44)
    m.box((1.38, 0.06, 0.045), (0, 0, 0.55), mat="frame")
    m.box((0.04, 0.06, 0.5), (0, 0, 0.29), mat="frame")
    m.box((0.09, 0.03, 0.014), (0.12, -0.045, 0.5), mat="brass", r=0.004)
    return m


def window_frame(m, w, h):
    for x in (-w / 2 + 0.03, w / 2 - 0.03):
        m.box((0.06, 0.09, h), (x, 0, h / 2), mat="frame")
    for z in (0.03, h - 0.03):
        m.box((w - 0.12, 0.09, 0.06), (0, 0, z), mat="frame")
    m.box((w - 0.1, 0.008, h - 0.1), (0, 0, h / 2), mat="glass", r=0)


def arched_window():
    """Round arch inside the same rectangular opening; metal spandrels fill the corners."""
    m = model("arched_a", "window", ("wall",))
    w, h, R, n = 1.5, 2.44, 0.69, 16
    zc = h - 0.06 - R
    window_frame(m, w, h)
    arc = [(R * math.cos(math.pi * i / n), zc + R * math.sin(math.pi * i / n)) for i in range(n + 1)]
    for s in (1, -1):
        half = arc[: n // 2 + 1] if s > 0 else arc[n // 2:]
        c = (s * R, h - 0.06)
        pts = [(x, z) for x, z in half] + [c]
        m.prism([(x, z) for x, z in pts], 0.05, (0, 0.025, 0), (90, 0, 0), mat="frame", r=0)
    m.tube([(x * 0.985, 0, zc + (z - zc) * 0.985) for x, z in arc], 0.022, n=6, mat="frame")
    m.box((1.38, 0.05, 0.034), (0, 0, zc), mat="frame", r=0.004)
    for x in (-0.23, 0.23):
        m.box((0.028, 0.05, zc - 0.05), (x, 0, zc / 2 + 0.03), mat="frame", r=0.004)
    m.box((1.38, 0.044, 0.026), (0, 0, zc / 2), mat="frame", r=0.004)
    for d in (45, 90, 135):
        a, q = math.radians(d), 0.24
        m.rod((q * math.cos(a), 0, zc + q * math.sin(a)), (R * math.cos(a), 0, zc + R * math.sin(a)), 0.012, n=6, mat="frame")
    m.tube([(0.24 * math.cos(math.pi * i / 8), 0, zc + 0.24 * math.sin(math.pi * i / 8)) for i in range(9)], 0.012, n=6, mat="frame")
    return m


# ---------- stairs: 3.7 m up = 3.6 m wall + 0.1 m floor slab ----------
RISE, STEPS = 3.7, 20
STAIR = {**MATS, "primary": mat("#a87146", "wood", 1.0), "secondary": mat("#22242a", "metal", 1.0, metal=0.65)}


def flight(m, n, z0, run=0.25, w=1.0, rails=(-1, 1)):
    """n risers going to +Y from y = 0; the last riser reaches the next level."""
    h = RISE / STEPS
    for i in range(n - 1):
        m.box((w - 0.1, run + 0.03, 0.045), (0, run * (i + 0.5), z0 + h * (i + 1) - 0.0225), mat="primary", r=0.008, grain=0)
    L, H1 = run * (n - 1), h * n
    for s in (-1, 1):
        x = s * (w / 2 - 0.025)
        P = [(0, 0), (0.24, 0), (L, H1 - h - 0.12), (L, H1 - 0.004), (L - 0.02, H1 - 0.004), (0, h + 0.02)]
        m.prism(P, 0.03, (x - 0.015, 0, z0), (90, 0, 90), mat="secondary", r=0)
    for s in rails:
        x = s * (w / 2 - 0.025)
        a, b = (x, run * 0.5, z0 + h + 0.9), (x, L - run * 0.5, z0 + H1 - h + 0.9)
        m.tube([(x, run * 0.5, z0 + h), a, b, (x, L - run * 0.5, z0 + H1 - h)], 0.018, n=8, mat="secondary")
        for i in range(1, n - 2):
            y, z = run * (i + 0.5), z0 + h * (i + 1)
            m.tube([(x, y, z - 0.03), (x, y, z + 0.9)], 0.007, n=5, mat="secondary", cap=False)


def stairs_straight():
    m = Model("straight_a", "stairs", ["floor"], None, STAIR)
    L = 0.25 * (STEPS - 1)
    with m.at((0, -L / 2, 0)):
        flight(m, STEPS, 0)
        m.anchor("path_1", (0, -0.3, 0), 180)
        m.anchor("path_2", (0, L + 0.3, RISE), 180)
    return m


def landing(m, x, y, z, w=1.0):
    m.box((w - 0.04, w - 0.04, 0.05), (x, y, z - 0.025), mat="primary", r=0.008)
    for a in (-1, 1):
        for b in (-1, 1):
            m.box((0.05, 0.05, z - 0.05), (x + a * (w / 2 - 0.06), y + b * (w / 2 - 0.06), (z - 0.05) / 2), mat="secondary", r=0.004)
        m.box((0.04, w - 0.2, 0.09), (x + a * (w / 2 - 0.06), y, z - 0.095), mat="secondary", r=0.004)


def stairs_l():
    """10 risers up, landing, then 10 risers to the agent's right (+X)."""
    m = Model("l_shape_a", "stairs", ["floor"], None, STAIR)
    n, L, z = 10, 0.25 * 9, RISE / 2
    with m.at((-(L + 1) / 2 + 0.5, -(L + 1) / 2, 0)):
        flight(m, n, 0)
        landing(m, 0, L + 0.5, z)
        with m.at((0.5, L + 0.5, 0), (0, 0, -90)):
            flight(m, n, z)
        r = 0.018
        m.tube([(-0.475, L + 0.03, z), (-0.475, L + 0.03, z + 0.9), (-0.475, L + 0.97, z + 0.9), (0.47, L + 0.97, z + 0.9), (0.47, L + 0.97, z)], r, n=8, mat="secondary")
        for k in range(1, 7):
            t = 0.03 + 0.94 * k / 7
            m.tube([(-0.475, L + t, z), (-0.475, L + t, z + 0.9)], 0.007, n=5, mat="secondary", cap=False)
            m.tube([(-0.475 + t, L + 0.97, z), (-0.475 + t, L + 0.97, z + 0.9)], 0.007, n=5, mat="secondary", cap=False)
        m.anchor("path_1", (0, -0.3, 0), 180)
        m.anchor("path_2", (0, L + 0.5, z), 90)
        m.anchor("path_3", (0.5 + L + 0.3, L + 0.5, RISE), 90)
    return m


def stairs_spiral():
    """One full turn around a post, 1.1 m radius."""
    m = Model("spiral_a", "stairs", ["floor"], None, STAIR)
    R, h, d = 1.1, RISE / STEPS, 360 / STEPS
    m.cyl(0.06, RISE + 0.95, (0, 0, (RISE + 0.95) / 2), n=16, mat="secondary")
    m.cyl(0.2, 0.02, (0, 0, 0.01), n=20, mat="secondary")
    m.ball(0.08, (0, 0, RISE + 0.98), n=12, rings=8, mat="secondary")
    rail = []
    for i in range(STEPS):
        a, z = -90 + d * i, h * (i + 1)
        e = [math.radians(k) for k in (-d / 2 - 2, 0, d / 2 + 2)]
        top = i == STEPS - 1
        outer = [(R * math.cos(k), R * math.sin(k)) for k in e] if not top else [(R, -0.42), (R, 0.42)]
        inner = [(0.05, 0.035), (0.05, -0.035)] if not top else [(0.05, 0.42), (0.05, -0.42)]
        with m.at((0, 0, z - 0.045), (0, 0, a)):
            m.prism(outer + inner, 0.045, mat="primary", r=0.006, grain=0)
            m.box((R - 0.1, 0.03, 0.05), (R / 2 + 0.02, 0, -0.025), mat="secondary", r=0.004)
            m.tube([(R - 0.04, 0, 0.0), (R - 0.04, 0, 0.945)], 0.008, n=5, mat="secondary", cap=False)
        k = math.radians(a)
        rail.append(((R - 0.04) * math.cos(k), (R - 0.04) * math.sin(k), z + 0.9))
        if i % 4 == 0 or top:
            m.anchor(f"path_{(i + 3) // 4 + 1}", ((0.68) * math.cos(k), 0.68 * math.sin(k), z), a + 180)
    m.tube(rail, 0.018, n=8, mat="secondary")
    return m


# ---------- surroundings: origin = centre of the office at floor level ----------
CITY = {**MATS, "paint": mat("#ffffff", None, rough=0.9), "city": mat("#7d5468", "city", None, rough=0.9, emit="#ffffff", emit_strength=0.9, emit_tex="city_glow")}
GREEN = {**MATS, "paint": mat("#ffffff", None, rough=0.9), "ground": mat("#ffffff", "plaster", 19.0, rough=1.2), "water": mat("#2f6f86", None, rough=0.12, metal=0.1)}
HOLE = (12.0, 10.5)          # half size of the free middle, m


def free(x, y, r=0.0):
    return abs(x) > HOLE[0] + r or abs(y) > HOLE[1] + r


def city():
    """Blocks around and below the office floor, windows glow at dusk."""
    m = Model("city_a", "surroundings", ["floor"], None, CITY)
    r = random.Random(4)
    base = -22.0
    for i in range(-9, 10):
        for j in range(-9, 10):
            x, y = i * 5.4 + r.uniform(-0.8, 0.8), j * 5.4 + r.uniform(-0.8, 0.8)
            if not free(x, y, 2.4):
                continue
            w, d, h = r.uniform(3, 4.2), r.uniform(3, 4.2), r.uniform(6, 19)
            u0, v0, z1 = r.randrange(16) / 16, r.randrange(16) / 16, base + h
            col = r.choice(["#ffffff", "#e6d6e0", "#cfc4dc", "#ffe6dc"])
            V = [(x + a * w / 2, y + b * d / 2, z) for z in (base, z1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            F, uv = [], []
            for k in range(4):
                q = (k + 1) % 4
                L = round((w if k % 2 == 0 else d) / 0.42) / 16
                F.append((k, q, q + 4, k + 4))
                uv.append([(u0, v0), (u0 + L, v0), (u0 + L, v0 + round(h / 0.55) / 16), (u0, v0 + round(h / 0.55) / 16)])
            m.add(V, F, "city", col, uv, jitter=0.03)
            m.add(V, [(4, 5, 6, 7)], "paint", "#6d4c60", jitter=0.05)
            m.box((0.9, 0.9, 0.7), (x + r.uniform(-0.8, 0.8), y + r.uniform(-0.8, 0.8), z1 + 0.35), mat="paint", col="#7a5568", r=0)
    m.box((120, 120, 0.2), (0, 0, base - 0.1), mat="paint", col="#3c2a3c", r=0, jitter=0)
    return m


def tree(m, r, x, y, s, z=0.0):
    lean = r.uniform(-0.15, 0.15)
    m.tube([(x, y, z), (x + lean * 0.4, y, z + 0.9 * s), (x + lean, y + 0.1, z + 1.7 * s)], [0.13 * s, 0.09 * s, 0.06 * s], n=6, mat="paint", col="#6a4a34")
    for _ in range(4):
        lathe_blob(m, r, (x + lean + r.uniform(-0.55, 0.55) * s, y + r.uniform(-0.55, 0.55) * s, z + r.uniform(1.8, 2.8) * s), r.uniform(0.6, 0.95) * s,
                   r.choice(["#5f9a45", "#4f8a3c", "#74ab50", "#86b85a"]))


def garden():
    """Lawn with trees, hedges, flower beds and stepping stones."""
    m = Model("garden_a", "surroundings", ["floor"], None, GREEN)
    r = random.Random(9)
    m.box((64, 64, 0.2), (0, 0, -0.25), mat="ground", col="#6f9c4c", r=0, jitter=0)
    m.box((26, 23, 0.06), (0, 0, -0.13), mat="ground", col="#b9a98e", r=0, jitter=0)
    n = 0
    while n < 27:
        x, y = r.uniform(-29, 29), r.uniform(-29, 29)
        if free(x, y, 3.2) and not (abs(x) < 1.8 and y < 0):
            tree(m, r, x, y, r.uniform(0.9, 1.5), -0.16)
            n += 1
    for s in (-1, 1):
        for k in range(9):
            lathe_blob(m, r, (s * 14.2, -9 + k * 2.2, 0.25), 0.62, r.choice(["#467a36", "#558c40"]), flat=0.8)
        for k in range(16):
            lathe_blob(m, r, (s * r.uniform(2.6, 10), -12.3 - r.uniform(0, 0.8), 0.0), r.uniform(0.14, 0.24), r.choice(["#e2574c", "#f0b43c", "#d76fa6", "#f4ead2", "#7f6fd0"]), n=6)
    for k in range(11):
        m.cyl(r.uniform(0.42, 0.56), 0.06, (r.uniform(-0.25, 0.25), -12.6 - k * 1.35, -0.13), n=9, mat="ground", col="#b8b0a2", bev=0.015)
    for x in range(-28, 29, 4):
        for y in (-31, 31):
            m.box((3.8, 0.08, 0.9), (x, y, 0.3), mat="paint", col="#a98055", r=0)
    return m


def waterside():
    """Stone quay on open water with a pier, two boats and hills on the far shore."""
    m = Model("waterside_a", "surroundings", ["floor"], None, GREEN)
    r = random.Random(12)
    V, F, n = [], [], 28
    for i in range(n + 1):
        for j in range(n + 1):
            x, y = (i / n - 0.5) * 90, (j / n - 0.5) * 90
            V.append((x, y, -1.5 + 0.1 * math.sin(x * 0.9 + y * 0.3) + 0.08 * math.sin(y * 1.1 - x * 0.4) + r.uniform(-0.03, 0.03)))
            if i and j:
                k = i * (n + 1) + j
                F.append((k - n - 2, k - 1, k, k - n - 1))
    m.add(V, F, "water", None, None, jitter=0)
    m.box((28, 25, 1.9), (0, 0, -1.05), mat="ground", col="#a89c8c", r=0.06)
    for k in range(14):
        m.box((2.0, 0.24, 0.05), (0, -12.9 - k * 0.5, -0.45), mat="paint", col="#9a7148", r=0.01, jitter=0.12)
        m.box((2.0, 0.2, 0.05), (0, -12.65 - k * 0.5, -0.45), mat="paint", col="#8d6640", r=0.01, jitter=0.12)
    for k in range(5):
        for s in (-1, 1):
            m.cyl(0.1, 2.2, (s * 0.95, -13 - k * 1.6, -0.9), n=8, mat="paint", col="#5a4230")
    for x, y, a, c in ((2.6, -16.5, 8, "#c8503c"), (-3.2, -15.2, -14, "#e9e1cf")):
        with m.at((x, y, -1.5), (0, 0, a)):
            hull = [(0.0, -1.9), (0.62, -0.9), (0.72, 0.6), (0.55, 1.6), (-0.55, 1.6), (-0.72, 0.6), (-0.62, -0.9)]
            m.prism(hull, 0.62, mat="paint", col=c, r=0.05)
            m.prism([(p * 0.82, q * 0.84) for p, q in hull], 0.02, (0, 0, 0.62), mat="paint", col="#b98a5a", r=0)
            for q in (-0.5, 0.6):
                m.box((1.1, 0.24, 0.05), (0, q, 0.72), mat="paint", col="#7c5637")
    for k in range(5):
        m.cyl(0.13, 0.5, (-11 + k * 5.5, -11.9, 0.1), n=10, mat="paint", col="#30343c", bev=0.04)
    for k in range(13):
        a = math.radians(8 + k * 13.5)
        lathe_blob(m, r, (43 * math.cos(a), 43 * math.sin(a), -2.5), r.uniform(6, 9), r.choice(["#5d7f5a", "#6b8c66", "#77947a"]), n=9, flat=r.uniform(0.5, 0.85))
    return m


FILES = {
    "architecture/walls/walls.glb": lambda: [straight("a", 0), straight("b", 0.5), straight("c", 1.0), corner(), end(), end("b"), window_wall(), door_wall()],
    **{f"architecture/walls/{k}.glb": (lambda k=k: wall_set(k)) for k in FINISH},
    "architecture/windows/windows.glb": lambda: [loft_window(), tall_window(), arched_window()],
    "architecture/glass/glass.glb": lambda: [f(*k) for k in (("dark", "frame"), ("wood", "wood_frame")) for f in (glass_panel, glass_corner, glass_door)],
    "architecture/floors/floors.glb": lambda: [
        floor("polished_concrete_a", "concrete", 3), floor("polished_concrete_b", "concrete", 3, (1, 1)),
        floor("polished_concrete_c", "concrete", 3, (2, 0)), floor("herringbone_a", "herringbone", 1)],
    "architecture/floors/wood_planks.glb": lambda: [floor(f"wood_planks_{v}", "planks", 1.5, (o, 0)) for v, o in (("a", 0), ("b", 1), ("c", 2))],
    "architecture/floors/carpet.glb": lambda: [floor("carpet_a", "primary", 0.25, mats=CARPET)],
    "architecture/floors/tiles.glb": lambda: [floor("tiles_a", "primary", 1, mats=TILES)],
    "architecture/stairs/stairs.glb": lambda: [stairs_straight(), stairs_l(), stairs_spiral()],
    "architecture/surroundings/city.glb": lambda: [city()],
    "architecture/surroundings/garden.glb": lambda: [garden()],
    "architecture/surroundings/waterside.glb": lambda: [waterside()],
}


def models():
    return [m for f in FILES.values() for m in f()]
