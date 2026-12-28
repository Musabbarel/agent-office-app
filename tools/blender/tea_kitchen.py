"""Tea kitchen (cay ocagi): counter, double teapot, tray, tulip glasses, sink, fridge, stool, tiled wall."""
import math

from kit import Model, mat

MATS = {
    "primary": mat("#4f7f78", "plaster", 1.0),                        # cabinet fronts, fridge
    "secondary": mat("#a8703f", "wood", 1.0),                         # worktop, shelves
    "steel": mat("#d5d8dc", "metal", 1.0, rough=0.42, metal=1.0),
    "tiles": mat("#e9e2d2", "tiles", 0.5),
    "tea_glass": mat("#e8f2f2", None, rough=0.05, alpha=0.13),
}
TEA, STONE, BRASS, RED = "#a8300c", "#ded6c8", "#c79243", "#b5392c"


def model(name, typ, placement=("floor",)):
    return Model(name, typ, list(placement), None, MATS)


def cabinet(m, w, doors, drawers=0, top=0.85):
    """Base unit 0.9 m high, 0.6 m deep, without the worktop."""
    m.box((w - 0.04, 0.5, 0.09), (0, 0.02, 0.045), mat="paint", col="#2b2a2a", r=0)
    m.box((w, 0.56, top - 0.1), (0, 0.02, 0.1 + (top - 0.1) / 2), mat="primary", r=0.006, col="#d8d8d8")
    if top < 0.85:                                  # open box around a basin
        z, h = (top + 0.85) / 2, 0.85 - top
        for x in (-w / 2 + 0.01, w / 2 - 0.01):
            m.box((0.02, 0.56, h), (x, 0.02, z), mat="primary", r=0, col="#d8d8d8")
        for y in (-0.25, 0.29):
            m.box((w - 0.04, 0.02, h), (0, y, z), mat="primary", r=0, col="#d8d8d8")
    b = w / doors
    for i in range(doors):
        x = -w / 2 + b * (i + 0.5)
        if i < drawers:
            for z, h in ((0.735, 0.2), (0.51, 0.22), (0.255, 0.26)):
                front(m, x, z, b - 0.014, h)
                m.tube([(x - 0.06, -0.268, z + 0.02), (x - 0.06, -0.295, z + 0.02), (x + 0.06, -0.295, z + 0.02), (x + 0.06, -0.268, z + 0.02)], 0.006, n=6, mat="paint", col=BRASS)
        else:
            front(m, x, 0.485, b - 0.014, 0.71)
            s = 1 if i % 2 else -1
            m.tube([(x - s * (b / 2 - 0.06), -0.268, 0.66), (x - s * (b / 2 - 0.06), -0.295, 0.66), (x - s * (b / 2 - 0.06), -0.295, 0.78), (x - s * (b / 2 - 0.06), -0.268, 0.78)], 0.006, n=6, mat="paint", col=BRASS)


def front(m, x, z, w, h):
    m.box((w, 0.018, h), (x, -0.268, z), mat="primary", r=0.004)
    e = 0.045
    for dx, dz, sx, sz in ((0, h / 2 - e / 2, w, e), (0, -h / 2 + e / 2, w, e), (w / 2 - e / 2, 0, e, h - 2 * e), (-w / 2 + e / 2, 0, e, h - 2 * e)):
        m.box((sx, 0.008, sz), (x + dx, -0.28, z + dz), mat="primary", r=0.002)


def counter():
    m = model("counter_a", "counter")
    cabinet(m, 1.8, 4, drawers=1)
    m.box((1.84, 0.64, 0.045), (0, 0, 0.8725), mat="secondary", r=0.008, seg=2)
    m.box((1.84, 0.02, 0.09), (0, 0.31, 0.94), mat="secondary", r=0.004)
    m.anchor("teapot_anchor", (-0.55, 0.02, 0.895))
    for i, x in enumerate((-0.05, 0.35, 0.72)):
        m.anchor(f"surface_{i + 1}", (x, 0, 0.895))
    m.anchor("stand_anchor", (0, -0.65, 0), 180)
    return m


def pot(m, z, r, h, spout, lid=True):
    """Belly, spout to +X, handle to -X."""
    p = [(0, z), (r * 0.82, z), (r, z + h * 0.18), (r * 0.98, z + h * 0.45), (r * 0.72, z + h * 0.85), (r * 0.6, z + h)]
    if lid:
        p += [(r * 0.62, z + h + 0.004), (r * 0.5, z + h + 0.016), (r * 0.1, z + h + 0.026), (0, z + h + 0.026)]
    else:
        p += [(0, z + h)]
    m.lathe(p, n=20, mat="steel")
    a = [(r * 0.9, 0, z + h * 0.35), (r * 1.25, 0, z + h * 0.5), (r * 1.42, 0, z + h * 0.8), (r * 1.62, 0, z + h * 0.95)]
    m.tube(a, [spout * 1.5, spout * 1.15, spout, spout * 0.85], n=8, mat="steel")
    if lid:
        m.ball(0.012, (0, 0, z + h + 0.036), n=10, rings=6, mat="paint", col="#241c18")
    H = [(-r * 0.75, 0, z + h * 0.8), (-r * 1.3, 0, z + h * 0.92), (-r * 1.5, 0, z + h * 0.62), (-r * 1.38, 0, z + h * 0.25), (-r * 0.96, 0, z + h * 0.2)]
    m.tube(H, 0.009, n=8, mat="paint", col="#241c18")


def teapot_stove():
    """Double teapot (caydanlik) on a small two-burner stove."""
    m = model("teapot_stove_a", "teapot", ("desk",))
    m.box((0.56, 0.36, 0.07), (0, 0, 0.047), mat="paint", col="#efe9dc", r=0.012, seg=2)
    m.box((0.5, 0.3, 0.008), (0, 0.01, 0.085), mat="paint", col="#2a2a2c", r=0.003)
    for x in (-0.23, 0.23):
        for y in (-0.13, 0.13):
            m.cyl(0.015, 0.014, (x, y, 0.007), n=8, mat="paint", col="#2a2a2c")
    for x in (-0.13, 0.13):
        m.cyl(0.035, 0.012, (x, 0.01, 0.094), n=14, mat="steel")
        for a in range(4):
            c, s = math.cos(math.radians(a * 90 + 45)), math.sin(math.radians(a * 90 + 45))
            m.tube([(x + 0.03 * c, 0.01 + 0.03 * s, 0.104), (x + 0.095 * c, 0.01 + 0.095 * s, 0.104), (x + 0.095 * c, 0.01 + 0.095 * s, 0.088)], 0.005, n=5, mat="paint", col="#2a2a2c")
        m.cyl(0.018, 0.022, (x, -0.19, 0.048), (90, 0, 0), n=12, mat="paint", col=RED)
        m.box((0.004, 0.004, 0.026), (x, -0.202, 0.048), mat="paint", col="#efe9dc", r=0)
    with m.at((-0.13, 0.01, 0)):
        pot(m, 0.109, 0.1, 0.13, 0.011, lid=False)
        pot(m, 0.24, 0.074, 0.095, 0.009)
    m.anchor("steam_anchor", (-0.01, 0.01, 0.34))
    return m


def saucer_glass(m, glass="tea_glass", n=16):
    """Tulip glass with tea, gilt rim, red-dotted saucer and spoon. 0.105 m tall."""
    m.lathe([(0, 0.0), (0.03, 0.0), (0.052, 0.009), (0.055, 0.012), (0.052, 0.0125), (0.03, 0.0045), (0, 0.004)], n=n + 4, mat="paint", col="#f7f3ea", jitter=0)
    for i in range(8):
        a = math.tau * i / 8
        m.cyl(0.004, 0.0012, (0.043 * math.cos(a), 0.043 * math.sin(a), 0.0105), n=6, bev=0, mat="paint", col=RED, jitter=0)
    prof = [(0.017, 0.006), (0.0235, 0.018), (0.0245, 0.032), (0.0195, 0.052), (0.0185, 0.062), (0.022, 0.08), (0.0275, 0.1)]
    m.lathe([(0, 0.007)] + [(r - 0.0022, z + 0.002) for r, z in prof[:-1]] + [(0, 0.082)], n=n, mat="paint", col=TEA, jitter=0)
    m.lathe([(0, 0.005)] + prof, n=n, mat=glass, jitter=0)
    m.lathe([(0.0272, 0.0985), (0.0284, 0.1005), (0.0272, 0.1025), (0.026, 0.1005), (0.0272, 0.0985)], n=n, mat="paint", col=BRASS, jitter=0)
    m.tube([(0.036, -0.03, 0.013), (0.041, 0.0, 0.0145), (0.04, 0.045, 0.016)], [0.0052, 0.0018, 0.0022], n=5, mat="paint", col="#c9ccd0", jitter=0)


def tea_glass():
    m = model("tea_glass_a", "tea_glass", ("desk",))
    saucer_glass(m)
    return m


def tray():
    """Hanging tea tray with three glasses."""
    m = model("tray_a", "tray", ("desk",))
    m.lathe([(0, 0), (0.155, 0), (0.17, 0.006), (0.178, 0.022), (0.174, 0.023), (0.164, 0.01), (0.15, 0.005), (0, 0.005)], n=32, mat="steel")
    for k in range(3):
        a = math.radians(90 + 120 * k)
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.172 * c, 0.172 * s, 0.018), (0.16 * c, 0.16 * s, 0.12), (0.06 * c, 0.06 * s, 0.24), (0, 0, 0.27)], 0.004, n=6, mat="steel")
        b = a + math.pi / 3
        with m.at((0.092 * math.cos(b), 0.092 * math.sin(b), 0.0055), (0, 0, 40 * k)):
            saucer_glass(m, n=10)
    m.tube([(0.024 * math.cos(math.tau * i / 12), 0, 0.292 + 0.024 * math.sin(math.tau * i / 12)) for i in range(12)], 0.004, n=6, mat="steel", closed=True)
    m.anchor("hold_anchor", (0, 0, 0.316))
    return m


def sugar_bowl():
    m = model("sugar_bowl_a", "sugar_bowl", ("desk",))
    m.lathe([(0, 0), (0.03, 0), (0.033, 0.005), (0.05, 0.022), (0.057, 0.045), (0.056, 0.06), (0.052, 0.06), (0.052, 0.044), (0, 0.04)], n=20, mat="paint", col="#f7f3ea", jitter=0)
    m.lathe([(0.0572, 0.044), (0.0582, 0.047), (0.0572, 0.05)], n=20, mat="paint", col=RED, jitter=0)
    r = m.rng
    for i in range(13):
        a, q = i * 2.4, 0.009 * math.sqrt(i) * 1.15
        m.box((0.015, 0.015, 0.012), (q * math.cos(a), q * math.sin(a), 0.056 + 0.012 * (1 - i / 13) * 1.2), (r.uniform(-25, 25), r.uniform(-25, 25), r.uniform(0, 90)), mat="paint", col="#fffdf6", r=0.0015)
    m.tube([(0.02, -0.01, 0.07), (0.05, -0.02, 0.075), (0.085, -0.03, 0.1)], [0.004, 0.003, 0.0035], n=6, mat="steel")
    return m


def sink():
    m = model("sink_a", "sink")
    cabinet(m, 0.9, 2, top=0.7)
    top, t = 0.8725, 0.045
    x0, y0 = 0.27, 0.19
    for c, s in (((0, -0.255), (0.94, 0.13)), ((0, 0.255), (0.94, 0.13)), ((-0.37, 0), (0.2, 0.38)), ((0.37, 0), (0.2, 0.38))):
        m.box((*s, t), (*c, top), mat="secondary", r=0, jitter=0, grain=0)
    m.box((0.94, 0.02, 0.09), (0, 0.31, 0.94), mat="secondary", r=0.004)
    # basin: rim, walls, floor
    V, F = [], []
    rings = [((x0 + 0.02, y0 + 0.02), 0.898), ((x0 - 0.004, y0 - 0.004), 0.9), ((x0 - 0.02, y0 - 0.02), 0.74), ((x0 - 0.06, y0 - 0.06), 0.72)]
    for (a, b), z in rings:
        V += [(-a, -b, z), (a, -b, z), (a, b, z), (-a, b, z)]
    for k in range(3):
        for i in range(4):
            j = (i + 1) % 4
            F.append((k * 4 + i, k * 4 + j, k * 4 + 4 + j, k * 4 + 4 + i))
    F.append((12, 13, 14, 15))
    m.add(V, F, "paint", "#c3c7cc")
    m.cyl(0.028, 0.006, (0, 0, 0.723), n=14, mat="paint", col="#4a4d52")
    m.cyl(0.026, 0.05, (0, 0.225, 0.92), n=14, mat="paint", col="#cdd1d6")
    m.tube([(0, 0.225, 0.94), (0, 0.225, 1.12)] + [(0, 0.205, 1.165), (0, 0.16, 1.185), (0, 0.11, 1.17), (0, 0.09, 1.13), (0, 0.09, 1.09)], 0.012, n=8, mat="paint", col="#cdd1d6")
    m.tube([(0.02, 0.225, 0.95), (0.06, 0.225, 0.965), (0.095, 0.215, 0.985)], 0.007, n=6, mat="paint", col="#cdd1d6")
    m.lathe([(0, 0.895), (0.03, 0.895), (0.032, 0.9), (0.032, 0.99), (0.012, 1.01), (0.011, 1.03), (0, 1.03)], (0.37, 0.2, 0), n=12, mat="paint", col="#d8b45a")
    m.tube([(0.37, 0.2, 1.03), (0.37, 0.2, 1.05), (0.37, 0.165, 1.052)], 0.005, n=6, mat="paint", col="#2b2a2a")
    m.anchor("surface_1", (-0.37, 0, 0.895))
    m.anchor("stand_anchor", (0, -0.65, 0), 180)
    return m


def fridge():
    m = model("fridge_a", "fridge")
    w, d, h = 0.56, 0.54, 1.12
    m.box((w, d, h), (0, 0.02, 0.05 + h / 2), mat="primary", r=0.05, seg=4)
    for z0, z1 in ((0.07, 0.74), (0.755, 1.155)):
        m.box((w - 0.006, 0.05, z1 - z0), (0, -0.272, (z0 + z1) / 2), mat="primary", r=0.022, seg=3)
    for x in (-0.22, 0.22):
        for y in (-0.18, 0.22):
            m.cyl(0.02, 0.055, (x, y, 0.0275), n=10, mat="paint", col="#2b2a2a")
    for z in (0.62, 0.86):
        m.tube([(-0.21, -0.295, z - 0.05), (-0.21, -0.33, z - 0.05), (-0.21, -0.33, z + 0.05), (-0.21, -0.295, z + 0.05)], 0.009, n=8, mat="steel")
    m.box((0.13, 0.006, 0.02), (0.14, -0.299, 1.09), mat="steel", r=0.002)
    for x, z, a, c in ((0.06, 0.55, 6, "#f3d35e"), (0.15, 0.47, -5, "#f4f0e6"), (0.02, 0.4, 3, "#8cc7c0")):
        m.box((0.08, 0.002, 0.09), (x, -0.2985, z), (0, a, 0), mat="paint", col=c, r=0)
        m.cyl(0.009, 0.006, (x, -0.301, z + 0.035), (90, 0, 0), n=8, mat="paint", col=RED)
    m.anchor("surface_1", (0, 0, 1.17))
    return m


def stool():
    m = model("stool_a", "stool")
    m.lathe([(0, 0.425), (0.17, 0.425), (0.18, 0.435), (0.18, 0.452), (0.17, 0.462), (0.12, 0.46), (0, 0.459)], n=24, mat="secondary")
    for k in range(4):
        a = math.radians(45 + 90 * k)
        c, s = math.cos(a), math.sin(a)
        m.tube([(0.115 * c, 0.115 * s, 0.43), (0.18 * c, 0.18 * s, 0.0)], [0.016, 0.012], n=8, mat="secondary")
    for z, r in ((0.16, 0.156),):
        m.tube([(r * math.cos(math.tau * i / 20), r * math.sin(math.tau * i / 20), z) for i in range(20)], 0.007, n=6, mat="paint", col=BRASS, closed=True)
    m.anchor("seat_anchor", (0, 0, 0.46))
    return m


def tiled_wall():
    """Splash-back 2.0 x 1.5 m with a cup shelf; hang it with its lower edge at counter height."""
    m = model("tiled_wall_a", "tiled_wall", ("wall",))
    w, h, d = 2.0, 1.5, 0.02
    m.box((w, d - 0.002, h), (0, -d / 2 - 0.001 + 0.001, 0), mat="paint", col="#cfc6b6", r=0, jitter=0)
    V = [(-w / 2, -d, -h / 2), (w / 2, -d, -h / 2), (w / 2, -d, h / 2), (-w / 2, -d, h / 2)]
    m.add(V, [(0, 1, 2, 3)], "tiles", None, [[(x / 0.5, z / 0.5) for x, _, z in V]], jitter=0)
    r = m.rng
    for k in range(20):                             # one patterned row, raised 2 mm
        x = -w / 2 + 0.1 * (k + 0.5)
        m.box((0.092, 0.004, 0.092), (x, -d - 0.001, -0.3), mat="paint", col=["#3f7f8c", "#c8693c", "#e6c15a"][k % 3], r=0.002)
        m.box((0.045, 0.002, 0.045), (x, -d - 0.004, -0.3), (0, 45, 0), mat="paint", col="#f4ecdb", r=0)
    m.box((1.5, 0.16, 0.026), (0, -d - 0.08, 0.2), mat="secondary", r=0.005)
    for x in (-0.6, 0.6):
        m.tube([(x, -d - 0.005, 0.08), (x, -d - 0.03, 0.09), (x, -d - 0.12, 0.185)], 0.008, n=6, mat="paint", col=BRASS)
        m.cyl(0.02, 0.008, (x, -d - 0.004, 0.08), (90, 0, 0), n=10, mat="paint", col=BRASS)
    cols = ["#e9e2d2", "#c8693c", "#3f7f8c", "#e6c15a"]
    for i in range(5):
        x = -0.6 + 0.13 * i + r.uniform(-0.01, 0.01)
        m.lathe([(0, 0), (0.03, 0), (0.036, 0.008), (0.038, 0.08), (0.034, 0.08), (0.032, 0.012), (0, 0.01)], (x, -d - 0.085, 0.213), n=12, mat="paint", col=cols[i % 4])
        m.tube([(x + 0.036, -d - 0.085, 0.28), (x + 0.06, -d - 0.085, 0.27), (x + 0.058, -d - 0.085, 0.24), (x + 0.036, -d - 0.085, 0.232)], 0.005, n=5, mat="paint", col=cols[i % 4])
    for i, c in enumerate(("#a8300c", "#5b7a3c", "#d9a441")):
        x = 0.28 + 0.13 * i
        m.cyl(0.045, 0.13, (x, -d - 0.085, 0.278), n=14, mat="paint", col=c, bev=0.006)
        m.cyl(0.047, 0.022, (x, -d - 0.085, 0.352), n=14, mat="paint", col="#efe6d2", bev=0.004)
        m.box((0.05, 0.002, 0.05), (x, -d - 0.1305, 0.275), mat="paint", col="#f4ecdb", r=0)
    m.anchor("surface_1", (0.08, -d - 0.085, 0.213))
    return m


FILES = {"tea_kitchen/tea_kitchen.glb": lambda: [counter(), teapot_stove(), tray(), tea_glass(), sugar_bowl(), sink(), fridge(), stool(), tiled_wall()]}


def models():
    return [m for f in FILES.values() for m in f()]
