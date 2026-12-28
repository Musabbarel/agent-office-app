"""Furniture style "modern white": white lacquer, brushed aluminium, cobalt fabric.

13 pieces, two designs (a, b) each. Slabs, waterfall edges, bent ribbons,
handleless fronts with shadow gaps, sled legs, LED line lamps. Blender space,
metres, front = -Y, origin at the floor centre (desk lamps: centre of the
underside). Slots: primary (lacquer), secondary (aluminium), accent (cobalt).
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, PLAN, SEAT, TOP, bar, circle, desk_anchors, fillet, pad, piping,
                                       ring, round_rect, shell, slab, spline, surfaces)
from furniture_scandinavian import castors, long_table_anchors, ring_of_chairs, row, stack, superellipse, vase
from kit import Model, mat

STYLE = "modern_white"
MATS = {
    "primary": mat("#f7f8f9", None, rough=0.24),
    "secondary": mat("#d6dadf", "metal", 1.0, rough=0.7, metal=0.55),
    "accent": mat("#3f6cf0", "fabric", 0.25),
    "shade": mat("#ffffff", None, rough=0.4, emit="#eaf1ff", emit_strength=3.0),
}
LAC, ALU, WOOL, LED = "primary", "secondary", "accent", "shade"
GAP, COBALT, GREY = "#8b929b", "#2450d8", "#ccd1d7"       # vertex tints
BOOKS = ("#f2f3f4", "#d5d9de", "#aeb6bf", "#2450d8", "#eceef0", "#7f8a96", "#262b33", "#dfe3e8", "#f7f7f7", "#6f8fe8")


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- parts ----------
def ribbon(m, path, depth, t, mat=LAC, y=0.0, e=0.005, r=0.0, n=4):
    """Bent sheet that runs along an (x, z) path and is `depth` deep along Y."""
    pts = fillet(path, r, n) if r else path
    with m.at((0, y, 0), (0, 0, 90)):
        shell(m, [(-x, z) for x, z in pts], depth, t, mat, e=e, nu=1)


def closed_loop(w, h, r, z=0.0, n=5):
    """Rounded rectangle as an (x, z) path that starts and ends in the middle of the bottom."""
    pts = fillet([(-w / 2, z), (w / 2, z), (w / 2, z + h), (-w / 2, z + h)], r, n, closed=True)
    first = next(i for i in range(len(pts)) if pts[i][1] <= z + 1e-6 and pts[i][0] > 0)
    pts = pts[first:] + pts[:first]
    return [(0, z), *pts, (0, z)]


def frame_leg(m, x, path, w=0.06, t=0.014, mat=ALU, r=0.05):
    """Flat bar bent in the Y-Z plane."""
    with m.at((x, 0, 0)):
        shell(m, fillet(path, r, 4), w, t, mat, e=0.004, nu=1)


def fronts(m, x, y, z, widths, h, gap=0.006, cols=()):
    """Row of handleless fronts; x is the left end, y the case front, z the middle."""
    for i, w in enumerate(widths):
        c = cols[i] if i < len(cols) else None
        m.box((w - gap, 0.018, h), (x + w / 2, y - 0.009, z), mat=ALU if c == "alu" else LAC, col=None if c == "alu" else c, r=0.0025, jitter=0.01)
        x += w


def blade_star(m, top, n=5, R=0.3):
    """Flat aluminium star with castors."""
    for i in range(n):
        with m.at(rot=(0, 0, 90 + 360 / n * i)):
            bar(m, (0, 0, 0.098), (0, -R - 0.018, 0.075), 0.044, 0.018, mat=ALU, r=0.006)
    castors(m, R, n, ALU, "#5b6068")
    m.lathe([(0, 0.08), (0.05, 0.08), (0.055, 0.09), (0.05, 0.12), (0.028, 0.13), (0.028, 0.24), (0.018, 0.245), (0.018, top - 0.01), (0.06, top), (0, top)], n=16, mat=ALU)


# ---------- desks ----------
def desk_a():
    """Waterfall slab on one side, aluminium sled on the other, floating drawer."""
    m = model("desk_a")
    ribbon(m, [(-0.9, 0), (-0.9, 0.73), (0.92, 0.73)], 0.9, 0.04, r=0.07)
    frame_leg(m, 0.76, [(-0.1, 0.703), (-0.38, 0.703), (-0.38, 0.008), (0.38, 0.008), (0.38, 0.703), (-0.1, 0.703)], 0.07, 0.016)
    m.box((0.46, 0.6, 0.15), (-0.64, -0.06, 0.615), mat=LAC, r=0.008, seg=2)
    m.box((0.44, 0.62, 0.02), (-0.64, -0.06, 0.7), mat=ALU, r=0.003)           # shadow gap
    m.box((0.44, 0.01, 0.13), (-0.64, -0.362, 0.612), mat=LAC, r=0.003)
    m.box((0.18, 0.012, 0.012), (-0.64, -0.366, 0.683), mat=ALU, r=0.003)
    m.box((1.55, 0.02, 0.2), (-0.1, 0.32, 0.61), mat=LAC, r=0.004)             # modesty panel
    m.box((0.5, 0.06, 0.004), (0.05, 0.38, TOP), mat=ALU, r=0.0015)          # cable slot
    m.box((0.46, 0.012, 0.002), (0.05, 0.372, TOP + 0.0025), mat=ALU, col="#5b6068", r=0)
    desk_anchors(m, -0.45, spots=((-0.7, -0.22), (0.7, -0.22), (-0.7, 0.2), (0.7, 0.2), (-0.43, 0.02), (0.43, 0.02)))
    return m


def desk_b():
    """Thin top on two trapezoid aluminium frames with a cobalt felt screen."""
    m = model("desk_b")
    slab(m, round_rect(1.9, 0.9, 0.02, 2), TOP, 0.024, LAC, r=0.004)
    for s in (-1, 1):
        frame_leg(m, s * 0.8, [(0, 0.719), (-0.27, 0.719), (-0.41, 0.008), (0.41, 0.008), (0.27, 0.719), (0, 0.719)], 0.08, 0.016)
    for y in (-0.2, 0.2):
        m.box((1.52, 0.05, 0.03), (0, y, 0.704), mat=ALU, r=0.004)
    pad(m, (1.7, 0.42, 0.034), (0, 0.468, 0.86), (90, 0, 0), r=0.015, crown=0.0, rs=2, grid=(1, 1))
    for x in (-0.6, 0.6):
        m.box((0.05, 0.05, 0.012), (x, 0.44, 0.72), mat=ALU, r=0.003)
        m.box((0.05, 0.012, 0.2), (x, 0.49, 0.78), mat=ALU, r=0.003)
    m.box((0.36, 0.5, 0.11), (0.56, -0.12, 0.635), mat=LAC, r=0.006)
    fronts(m, 0.385, -0.37, 0.635, (0.35,), 0.1, cols=(COBALT,))
    m.box((0.3, 0.44, 0.012), (0.56, -0.12, 0.694), mat=ALU, r=0.002)
    desk_anchors(m, -0.45, spots=((-0.7, -0.2), (0.7, -0.2), (-0.72, 0.2), (0.72, 0.2), (-0.44, 0.02), (0.44, 0.02)))
    return m


def desk_lead_a():
    """Heavy waterfall slab that rests on a long low block; cobalt writing mat."""
    m = model("desk_lead_a")
    ribbon(m, [(-1.165, 0), (-1.165, 0.715), (1.2, 0.715)], 1.06, 0.07, r=0.05, e=0.007)
    x, w = 0.82, 0.56                                       # drawer block on the right
    m.box((w - 0.1, 0.94, 0.06), (x, 0.0, 0.03), mat=ALU, r=0.004)
    m.box((w, 1.0, 0.54), (x, 0.0, 0.33), mat=LAC, r=0.006, seg=2)
    m.box((w - 0.03, 0.006, 0.51), (x, -0.501, 0.33), mat=LAC, col=GAP, r=0)
    z = 0.588
    for h, c in ((0.12, None), (0.16, None), (0.226, None)):
        fronts(m, x - w / 2 + 0.012, -0.501, z - h / 2, (w - 0.024,), h, cols=(c,))
        z -= h + 0.006
    m.box((w - 0.08, 0.94, 0.09), (x, 0, 0.64), mat=ALU, r=0.004)              # recessed neck
    m.box((1.72, 0.03, 0.42), (-0.3, 0.36, 0.47), mat=LAC, r=0.005)
    m.box((1.72, 0.036, 0.012), (-0.3, 0.36, 0.42), mat=ALU, r=0.002)
    m.box((2.2, 0.03, 0.003), (0.05, 0.41, TOP), mat=ALU, r=0.001)              # inlaid cable rail
    pad(m, (0.98, 0.44, 0.007), (0, -0.27, TOP + 0.0035), r=0.003, crown=0, grid=(1, 1), rs=1)
    desk_anchors(m, -0.53, back=0.18, key_z=TOP + 0.007, spots=((-0.92, -0.25), (0.92, -0.25), (-0.92, 0.2), (0.92, 0.2), (-0.62, 0.0), (0.66, 0.0), (-0.55, 0.33), (0.55, 0.33)))
    return m


def desk_lead_b():
    """Rounded-back top on two leaning slabs, floating cobalt drawers."""
    m = model("desk_lead_b")
    w, d = 2.4, 1.1
    outline = [(-w / 2 + 0.03, -d / 2), (w / 2 - 0.03, -d / 2), (w / 2, -d / 2 + 0.03)]
    outline += fillet([(w / 2, 0), (w / 2, d / 2), (0, d / 2)], 0.42, 8)[1:-1]
    outline += fillet([(0, d / 2), (-w / 2, d / 2), (-w / 2, 0)], 0.42, 8)[1:-1] + [(-w / 2, -d / 2 + 0.03)]
    slab(m, outline, TOP, 0.036, LAC, r=0.006)
    slab(m, [(x * 0.985, y * 0.97) for x, y in outline], TOP - 0.034, 0.014, ALU, r=0.002, seg=1)
    for s in (-1, 1):                                       # leaning slab legs
        q = [(0.72, 0), (0.78, 0), (0.98, 0.704), (0.92, 0.704)]
        with m.at((0, 0.42, 0), (90, 0, 0), (s, 1, 1)):
            m.prism(q, 0.84, mat=LAC, r=0.005)
        x = s * 0.68
        m.box((0.38, 0.6, 0.105), (x, -0.1, 0.63), mat=LAC, r=0.006)
        m.box((0.34, 0.56, 0.026), (x, -0.1, 0.692), mat=ALU, r=0.003)
        fronts(m, x - 0.185, -0.4, 0.63, (0.37,), 0.096, cols=(COBALT if s > 0 else None,))
    m.box((1.62, 0.024, 0.3), (0, 0.3, 0.4), mat=LAC, r=0.004)
    for z in (0.575, 0.225):
        m.box((1.66, 0.04, 0.012), (0, 0.3, z), mat=ALU, r=0.003)
    m.cyl(0.04, 0.006, (0.62, 0.3, TOP), n=20, bev=0.002, mat=ALU)            # cable port
    m.cyl(0.028, 0.003, (0.62, 0.3, TOP + 0.0035), n=16, bev=0.001, mat=ALU, col="#5b6068")
    desk_anchors(m, -d / 2, back=0.2, spots=((-0.95, -0.28), (0.95, -0.28), (-0.92, 0.14), (0.92, 0.14), (-0.62, -0.05), (0.64, -0.05), (-0.45, 0.38), (0.4, 0.4)))
    return m


# ---------- chairs ----------
def office_chair_a():
    """Taut ribbed cobalt back in a white hoop, white T-arms, aluminium star."""
    m = model("office_chair_a")
    blade_star(m, 0.375)
    m.box((0.24, 0.26, 0.05), (0, 0.02, 0.385), mat=LAC, r=0.014, seg=2)
    pad(m, (0.52, 0.5, 0.07), (0, -0.02, 0.425), r=0.032, crown=0.008, grid=(4, 4))
    m.prism(round_rect(0.5, 0.48, 0.07, 3), 0.014, (0, -0.02, 0.386), mat=LAC, r=0.004)
    side = spline([(0.265, 0.55), (0.245, 0.64), (0.262, 0.78), (0.3, 0.95), (0.345, 1.09)], 3)

    def w(s):
        return 0.45 + 0.05 * math.sin(math.pi * min(1, s * 1.15))
    P = shell(m, side, 0.5, 0.022, ribs=13, rib=0.006, per=2, e=0.008, cr=0.06, nu=1, width=w)
    S = (0, 0.012, 0.045, 0.1, 0.3, 0.5, 0.7, 0.9, 0.955, 0.988, 1)
    rim = [P(k, 1.0) for k in S] + [P(1, u) for u in (0.4, -0.4)] + [P(k, -1.0) for k in S[::-1]] + [P(0, u) for u in (-0.4, 0.4)]
    m.tube(rim, 0.0135, n=8, mat=LAC, closed=True)
    spine = spline([(0, 0.1, 0.375), (0, 0.27, 0.4), (0, 0.315, 0.52), (0, 0.29, 0.66), (0, 0.292, 0.76)], 3)
    for x in (-0.05, 0.05):
        m.tube([(x * (1 + 2.2 * i / len(spine)), y, z) for i, (_, y, z) in enumerate(spine)], 0.0125, mat=ALU)
    for s in (-1, 1):
        m.box((0.06, 0.05, 0.016), (s * 0.285, 0.03, 0.39), mat=ALU, r=0.004)
        bar(m, (s * 0.32, 0.03, 0.384), (s * 0.325, 0.03, 0.655), 0.016, 0.045, mat=ALU, r=0.005)
        m.box((0.07, 0.25, 0.024), (s * 0.325, 0.0, 0.662), mat=LAC, r=0.011, seg=2)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def bucket(m, w=0.53, top=0.83, t=0.018):
    """Crisp white seat shell, open at the sides."""
    side = spline([(-0.25, 0.4), (-0.22, 0.424), (-0.1, 0.424), (0.08, 0.42), (0.17, 0.44), (0.225, 0.52), (0.25, 0.66), (0.275, top)], 3)
    return shell(m, side, w, t, LAC, e=0.006, cr=0.08, bow=0.055, nu=6)


def office_chair_b():
    """White shell on a four-blade star with a cobalt pad and a round lumbar pad."""
    m = model("office_chair_b")
    blade_star(m, 0.385, 4, 0.29)
    m.cyl(0.1, 0.03, (0, 0, 0.398), n=18, mat=ALU)
    P = bucket(m, 0.56, 0.86)
    m.prism(superellipse(0.45, 0.39, 4, 28), 0.034, (0, -0.052, SEAT - 0.034), mat=WOOL, r=0.014, seg=2)
    _, y, z = P(0.8, 0, 0.022)
    m.prism(superellipse(0.33, 0.2, 4, 28), 0.034, (0, y, z), (82, 0, 0), mat=WOOL, r=0.013, seg=2)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """White shell with a full cobalt pad on an aluminium sled."""
    m = model("meeting_chair_a")
    bucket(m, 0.5, 0.82)
    m.prism(superellipse(0.41, 0.37, 5, 28), 0.032, (0, -0.048, SEAT - 0.032), mat=WOOL, r=0.012, seg=2)
    for s in (-1, 1):
        x = s * 0.225
        m.tube(fillet([(s * 0.1, -0.12, 0.408), (x, -0.13, 0.4), (x, -0.22, 0.01), (x, 0.26, 0.01), (x, 0.14, 0.4), (s * 0.1, 0.12, 0.406)], 0.045, 3), 0.0095, mat=ALU)
    for y in (-0.12, 0.12):
        m.box((0.24, 0.03, 0.012), (0, y, 0.408), mat=ALU, r=0.003)
    m.tube([(-0.225, 0.245, 0.012), (0.225, 0.245, 0.012)], 0.0085, mat=ALU)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Cantilever chair bent from one white sheet, slim cobalt cushion."""
    m = model("meeting_chair_b")
    path = fillet([(-0.24, 0.013), (0.25, 0.013), (-0.25, 0.425), (0.19, 0.415), (0.29, 0.83)], 0.085, 5)
    shell(m, path, 0.45, 0.026, LAC, e=0.008, cr=0.04, nu=1)
    m.prism(round_rect(0.39, 0.34, 0.03, 3), 0.026, (0, -0.0, SEAT - 0.026), mat=WOOL, r=0.01, seg=2)
    with m.at((0, 0.227, 0.665), (76.5, 0, 0)):
        m.prism(round_rect(0.36, 0.17, 0.03, 3), 0.022, (0, 0, 0), mat=WOOL, r=0.009, seg=2)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Modular block sofa on a white platform with a built-in side ledge."""
    m = model("sofa_a")
    m.box((2.4, 0.86, 0.06), (0, 0, 0.13), mat=LAC, r=0.008, seg=2)
    m.box((2.2, 0.66, 0.1), (0, 0, 0.05), mat=LAC, col=GAP, r=0.004)
    y = -0.01
    for i in (-1, 0, 1):
        x = -0.09 + i * 0.665
        c = "accent" if i == 1 else "fabric"
        kw = {} if i == 1 else dict(col=GREY)
        pad(m, (0.66, 0.84, 0.18), (x, y, 0.25), r=0.02, crown=0, grid=(1, 1), mat=c, **kw)
        pad(m, (0.655, 0.62, 0.13), (x, y - 0.105, 0.395), r=0.035, crown=0.008, grid=(4, 4), mat=c, **kw)
        h = 0.36 if i else 0.46
        pad(m, (0.655, h, 0.2), (x, 0.315, 0.335 + h / 2), (90, 0, 0), r=0.045, crown=0.012, grid=(4, 3), mat=c, **kw)
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.15, SEAT))
    pad(m, (0.09, 0.84, 0.46), (-1.13, y, 0.392), r=0.03, crown=0, grid=(1, 1), mat="fabric", col=GREY)
    # ledge: white box with an open slot
    x = 1.055
    for z in (0.49, 0.3):
        m.box((0.25, 0.84, 0.03), (x, y, z), mat=LAC, r=0.006, seg=2)
    m.box((0.25, 0.02, 0.33), (x, 0.39, 0.325), mat=LAC, r=0.004)
    m.box((0.02, 0.83, 0.33), (x - 0.115, y, 0.325), mat=LAC, r=0.004)
    for k, c in enumerate(("#2450d8", "#eceef0", "#7f8a96")):               # magazines in the slot
        m.box((0.18, 0.26, 0.018), (x + 0.01, -0.22 + 0.01 * k, 0.324 + 0.0185 * k), (0, 0, 4 * k - 4), mat=LAC, col=c, r=0)
    return m


def sofa_b():
    """Cobalt cushions in a bent white tray on aluminium sleds."""
    m = model("sofa_b")
    ribbon(m, [(-1.15, 0.64), (-1.15, 0.225), (1.15, 0.225), (1.15, 0.64)], 0.84, 0.032, r=0.11, e=0.006, n=5)
    m.box((2.262, 0.03, 0.49), (0, 0.4, 0.545), (-6, 0, 0), mat=LAC, r=0.008, seg=2)
    for s in (-1, 1):
        frame_leg(m, s * 0.84, [(0, 0.203), (-0.34, 0.203), (-0.34, 0.008), (0.34, 0.008), (0.34, 0.203), (0, 0.203)], 0.05, 0.016, r=0.035)
    for i in (-1, 0, 1):
        x = i * 0.7
        pad(m, (0.695, 0.72, 0.215), (x, -0.045, 0.3525), r=0.045, crown=0.008, grid=(4, 4))
        piping(m, 0.688, 0.712, (x, -0.045, 0.41), corner=0.04, r=0.004, mat=WOOL)
        pad(m, (0.69, 0.4, 0.15), (x, 0.282, 0.64), (80, 0, 0), r=0.05, crown=0.014, grid=(4, 3))
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (x, -0.15, SEAT))
    return m


def armchair_a():
    """White pod with a deep cobalt lining on a round aluminium foot."""
    m = model("armchair_a")
    m.lathe([(0, 0), (0.27, 0), (0.275, 0.006), (0.265, 0.016), (0.06, 0.03), (0.036, 0.06), (0.036, 0.2), (0.12, 0.225), (0, 0.225)], n=28, mat=ALU)
    m.lathe([(0, 0.2), (0.16, 0.205), (0.27, 0.24), (0.335, 0.3), (0.34, 0.315), (0, 0.315)], (0, 0.0, 0), n=28, mat=LAC)
    plan = spline([(-0.27, -0.33), (-0.355, -0.2), (-0.385, 0.0), (-0.34, 0.2), (-0.19, 0.335), (0, 0.375), (0.19, 0.335), (0.34, 0.2), (0.385, 0.0), (0.355, -0.2), (0.27, -0.33)], 3)

    def h(s):
        t = min(1, max(0, (0.5 - abs(s - 0.5) - 0.02) / 0.42))
        return 0.26 + 0.36 * t * t * (3 - 2 * t)
    with m.at((0, 0, 0.27), PLAN):
        shell(m, plan, 0.6, 0.024, LAC, e=0.009, cr=0.03, nu=2, width=h, shift=lambda s: h(s) / 2)
        inner = [(x * 0.925, y * 0.925) for x, y in plan][1:-1]
        shell(m, inner, 0.6, 0.045, WOOL, e=0.018, cr=0.03, nu=2, width=lambda s: h(0.03 + s * 0.94) - 0.03, shift=lambda s: h(0.03 + s * 0.94) / 2)
    m.prism(superellipse(0.68, 0.66, 2.8, 32), 0.165, (0, -0.02, SEAT - 0.165), mat=WOOL, r=0.045, seg=3)
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


def armchair_b():
    """Lounge ribbon: one white cantilever sheet with cobalt block cushions."""
    m = model("armchair_b")
    path = fillet([(0.36, 0.015), (-0.36, 0.015), (-0.36, 0.33), (0.17, 0.29), (0.42, 0.88)], 0.1, 5)
    shell(m, path, 0.68, 0.03, LAC, e=0.009, cr=0.03, nu=1)
    pad(m, (0.62, 0.53, 0.13), (0, -0.085, 0.396), (3, 0, 0), r=0.04, crown=0.01, grid=(4, 4))
    pad(m, (0.62, 0.52, 0.12), (0, 0.232, 0.665), (67, 0, 0), r=0.04, crown=0.01, grid=(4, 4))
    for s in (-1, 1):                                       # arm bars
        m.tube(fillet([(s * 0.345, -0.3, 0.32), (s * 0.375, -0.3, 0.32), (s * 0.375, -0.3, 0.585), (s * 0.375, 0.27, 0.585), (s * 0.345, 0.29, 0.58)], 0.04, 3), 0.011, mat=ALU)
        m.box((0.05, 0.38, 0.02), (s * 0.375, -0.02, 0.602), mat=LAC, r=0.008, seg=2)
    m.anchor("seat_anchor", (0, -0.12, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Long slab on two bent white portals with an aluminium media channel."""
    m = model("meeting_table_a")
    w, d = 2.8, 1.2
    slab(m, round_rect(w, d, 0.03, 3), TOP, 0.04, LAC, r=0.006)
    slab(m, round_rect(w - 0.06, d - 0.06, 0.02, 2), TOP - 0.038, 0.012, ALU, r=0.002, seg=1)
    for s in (-1, 1):
        with m.at((s * 0.88, 0, 0), (0, 0, 90)):
            ribbon(m, closed_loop(0.88, 0.67, 0.08, 0.0175), 0.16, 0.035)
    m.box((1.66, 0.12, 0.05), (0, 0, 0.67), mat=ALU, r=0.004)
    m.box((1.3, 0.12, 0.004), (0, 0, TOP), mat=ALU, r=0.0015)
    m.box((1.26, 0.022, 0.003), (0, -0.03, TOP + 0.002), mat=ALU, col="#5b6068", r=0)
    m.box((0.12, 0.07, 0.003), (0.5, 0.016, TOP + 0.002), mat=LAC, col=COBALT, r=0)
    long_table_anchors(m, w, d)
    return m


def meeting_table_b():
    """Round table on a flared trumpet foot with an aluminium shadow ring."""
    m = model("meeting_table_b")
    slab(m, circle(0.8, 56), TOP, 0.026, LAC, r=0.009)
    m.cyl(0.74, 0.012, (0, 0, 0.719), n=48, bev=0.003, mat=ALU)
    m.lathe([(0, 0), (0.4, 0), (0.41, 0.006), (0.405, 0.016), (0.3, 0.034), (0.18, 0.07), (0.1, 0.14), (0.068, 0.24), (0.062, 0.38), (0.075, 0.5), (0.12, 0.61), (0.21, 0.68), (0.32, 0.7135), (0, 0.7135)], n=40, mat=LAC)
    ring(m, 0.0665, 0.006, 0.36, 0.385, n=28, mat=ALU)
    ring_of_chairs(m, 6, 1.03, 0.55)
    return m


def coffee_table_a():
    """Two sliding slabs at different heights, joined by a cobalt block."""
    m = model("coffee_table_a")
    m.box((0.6, 0.5, 0.05), (-0.18, 0.02, 0.025), mat=ALU, r=0.004)
    m.box((0.84, 0.7, 0.05), (-0.18, 0.02, 0.21), mat=LAC, r=0.006, seg=2)
    m.box((0.74, 0.6, 0.14), (-0.18, 0.02, 0.118), mat=LAC, r=0.005)
    m.box((0.3, 0.36, 0.13), (0.03, 0.02, 0.297), mat=LAC, col=COBALT, r=0.005)
    m.box((0.84, 0.56, 0.036), (0.24, -0.06, 0.38), mat=LAC, r=0.006, seg=2)
    m.box((0.06, 0.4, 0.352), (0.56, -0.06, 0.186), mat=ALU, r=0.004)
    m.box((0.18, 0.44, 0.01), (0.56, -0.06, 0.005), mat=ALU, r=0.003)
    z = 0.398
    stack(m, -0.4, -0.18, 0.235, 2, 0.24, 0.18, cols=BOOKS)
    surfaces(m, [(0.02, -0.1, z), (0.45, 0.05, z), (0.25, -0.22, z), (0.2, 0.12, z), (-0.42, 0.2, 0.235)])
    return m


def coffee_table_b():
    """Pill-shaped loop with a cobalt divider and a slim aluminium foot."""
    m = model("coffee_table_b")
    z = 0.4
    m.box((0.86, 0.44, 0.05), (0, 0, 0.025), mat=ALU, r=0.004)
    ribbon(m, closed_loop(1.18, 0.33, 0.155, 0.055, 6), 0.62, 0.03)
    m.box((0.02, 0.58, 0.304), (0.2, 0, 0.22), mat=LAC, col=COBALT, r=0.003)
    stack(m, -0.18, -0.12, 0.07, 3, 0.28, 0.21, cols=BOOKS)
    surfaces(m, [(-0.32, -0.1, z), (0.32, 0.1, z), (0, -0.17, z), (0, 0.15, z), (-0.2, 0.12, z), (0.38, -0.14, z)])
    return m


def side_table_a():
    """C-shaped white ribbon with an aluminium foot plate and brace."""
    m = model("side_table_a")
    z = 0.56
    ribbon(m, [(0.2, 0.021), (-0.2, 0.021), (-0.2, z - 0.011), (0.23, z - 0.011)], 0.4, 0.022, r=0.05)
    m.box((0.34, 0.36, 0.01), (0.01, 0, 0.005), mat=ALU, r=0.003)
    m.box((0.012, 0.3, 0.4), (-0.182, 0, 0.29), mat=ALU, r=0.003)
    m.box((0.02, 0.24, 0.13), (-0.135, 0.0, 0.32), mat=LAC, col=COBALT, r=0.004)      # pocket
    m.box((0.05, 0.24, 0.012), (-0.155, 0, 0.26), mat=LAC, col=COBALT, r=0.003)
    m.box((0.012, 0.19, 0.2), (-0.157, 0.0, 0.365), mat=LAC, col="#d5d9de", r=0.001)
    surfaces(m, [(0, 0, z), (0.12, -0.1, z), (-0.08, 0.1, z)])
    return m


def side_table_b():
    """Two stacked cubes, the lower one open, turned against each other."""
    m = model("side_table_b")
    m.box((0.36, 0.36, 0.02), (0, 0, 0.01), mat=ALU, r=0.003)
    ribbon(m, closed_loop(0.4, 0.246, 0.02, 0.031, 3), 0.42, 0.022)
    m.box((0.4, 0.012, 0.25), (0, 0.19, 0.154), mat=LAC, col=COBALT, r=0)
    m.box((0.3, 0.3, 0.022), (0, 0, 0.298), mat=ALU, r=0.003)
    with m.at((0, 0, 0), (0, 0, 14)):
        m.box((0.42, 0.42, 0.24), (0, 0, 0.429), mat=LAC, r=0.007, seg=2)
        m.box((0.396, 0.006, 0.216), (0, -0.2095, 0.429), mat=LAC, col=GAP, r=0)
        m.box((0.384, 0.014, 0.204), (0, -0.215, 0.429), mat=LAC, r=0.003)
    stack(m, 0.02, -0.12, 0.042, 3, 0.26, 0.19, cols=BOOKS)
    z = 0.549
    surfaces(m, [(0, 0, z), (-0.1, -0.09, z), (0.1, 0.09, z)])
    return m


# ---------- storage ----------
def bookshelf_a():
    """Strict white grid with doors, books, cobalt boxes and white ceramics."""
    m = model("bookshelf_a")
    D, t, z0 = 0.34, 0.022, 0.06
    cols, rows, c, r = 3, 5, 0.42, 0.372
    W, H = cols * c + t, z0 + rows * r + t
    m.box((W - 0.08, D - 0.06, z0), (0, 0.01, z0 / 2), mat=ALU, r=0.003)
    for i in range(cols + 1):
        outer = i in (0, cols)
        top = H if outer else H - t / 2                     # inner uprights end inside the top board
        m.box((t, D if outer else D - 0.008, top - z0), (-W / 2 + t / 2 + i * c, 0, (top + z0) / 2), mat=LAC, r=0.004 if outer else 0.002, jitter=0.01)
    for k in range(rows + 1):
        m.box((W - 2 * t + 0.01, D - 0.004, t), (0, 0, z0 + t / 2 + k * r), mat=LAC, r=0.002, jitter=0.01)
    m.box((W - 0.02, 0.008, H - z0 - 0.02), (0, D / 2 - 0.01, (H + z0) / 2), mat=LAC, col="#e3e7ec", r=0)

    def cell(i, k):
        return -W / 2 + t + i * c, z0 + t + k * r
    iw, ih, y, dp = c - t, r - t, -0.145, 0.24
    for i, k, col in ((0, 0, None), (1, 0, COBALT), (2, 0, None), (2, 2, None), (0, 3, GREY)):      # push doors
        x, z = cell(i, k)
        m.box((iw - 0.006, 0.018, ih - 0.006), (x + iw / 2, -D / 2 + 0.008, z + ih / 2), mat=LAC, col=col, r=0.0025, jitter=0.01)
        m.cyl(0.011, 0.004, (x + iw - 0.035, -D / 2 - 0.001, z + ih - 0.035), AXIS["y"], n=12, bev=0.001, mat=ALU)

    def books(i, k, a, b, h, lean=True):
        x, z = cell(i, k)
        row(m, x + 0.005 + a * iw, x + iw * b - 0.005, y, z, h, dp, BOOKS, lean)
    books(0, 1, 0, 1, 0.31)
    books(1, 1, 0, 0.55, 0.29, False)
    x, z = cell(1, 1)
    vase(m, (x + 0.31, -0.01, z), 0.24, 0.05, "#f4f5f6")
    x, z = cell(2, 1)
    top = stack(m, x + 0.15, y, z, 4, 0.24, 0.18, cols=BOOKS)
    m.ball(0.05, (x + 0.15, y + 0.09, top + 0.048), n=14, rings=8, mat="paint", col=COBALT)
    books(2, 1, 0.72, 1, 0.3, False)
    x, z = cell(0, 2)
    m.box((0.32, 0.26, 0.2), (x + iw / 2, 0, z + 0.1), mat="paint", col=COBALT, r=0.008, seg=2)       # box
    m.box((0.08, 0.004, 0.035), (x + iw / 2, -0.131, z + 0.13), mat="paint", col="#f2f3f4", r=0)
    books(1, 2, 0, 1, 0.31)
    books(1, 3, 0.35, 1, 0.3, False)
    x, z = cell(1, 3)
    ring(m, 0.05, 0.014, -0.02, 0.02, "paint", 18, (x + 0.075, -0.02, z + 0.05), (90, 0, 25))
    books(2, 3, 0, 1, 0.31)
    x, z = cell(0, 4)
    vase(m, (x + 0.09, 0, z), 0.27, 0.055, "#2b3038")
    vase(m, (x + 0.22, -0.03, z), 0.15, 0.06, "#f4f5f6")
    books(0, 4, 0.74, 1, 0.28, False)
    books(1, 4, 0, 0.8, 0.29)
    books(2, 4, 0, 0.45, 0.3, False)
    x, z = cell(2, 4)
    m.box((0.17, 0.014, 0.22), (x + 0.3, 0.02, z + 0.111), (-9, 0, 0), mat=ALU, r=0.003)        # picture
    m.box((0.145, 0.004, 0.195), (x + 0.3, 0.0118, z + 0.111), (-9, 0, 0), mat="paint", col="#f6f7f8", r=0)
    m.box((0.05, 0.004, 0.13), (x + 0.28, 0.0092, z + 0.111), (-9, 0, 0), mat="paint", col=COBALT, r=0)
    surfaces(m, [(-0.42, 0, H), (0, 0, H), (0.42, 0, H)])
    return m


def bookshelf_b():
    """Serpentine shelf: one white ribbon that climbs from side to side."""
    m = model("bookshelf_b")
    X, t, D = 0.58, 0.028, 0.32
    levels = [0.074, 0.46, 0.846, 1.232, 1.618, 1.95]
    path = [(X, levels[0])]
    for k, z in enumerate(levels):
        s = -1 if k % 2 == 0 else 1
        path += [(s * X, z)] + ([(s * X, levels[k + 1])] if k < len(levels) - 1 else [])
    path = [p for i, p in enumerate(path) if i == 0 or p != path[i - 1]]
    ribbon(m, path, D, t, r=0.07)
    m.box((0.9, 0.24, 0.06), (0, 0, 0.03), mat=ALU, r=0.004)
    for x in (-0.36, 0.36):                                 # rear uprights
        m.box((0.03, 0.012, 1.93), (x, D / 2 + 0.006, 0.985), mat=ALU, r=0.003)
    z = [v + t / 2 for v in levels]
    row(m, -0.5, -0.1, -0.13, z[1], 0.29, 0.23, BOOKS)
    top = stack(m, 0.22, -0.11, z[3], 3, 0.25, 0.18, cols=BOOKS)
    m.box((0.1, 0.1, 0.1), (0.22, -0.02, top + 0.05), (0, 0, 20), mat="paint", col=COBALT, r=0.006)
    m.box((0.34, 0.25, 0.2), (0.26, 0, z[0] + 0.1), mat="paint", col="#cfd4da", r=0.008, seg=2)
    m.box((0.352, 0.262, 0.04), (0.26, 0, z[0] + 0.2), mat="paint", col="#cfd4da", r=0.006)
    free = [(-0.25, 0), (0.12, 1), (0.38, 1), (-0.36, 2), (0, 2), (0.36, 2), (-0.36, 3), (-0.05, 3), (-0.36, 4), (0, 4), (0.36, 4), (0, 5), (0.36, 5)]
    surfaces(m, [(x, 0, z[i]) for x, i in free])
    return m


def cabinet_a():
    """Floating lowboard: white loop, push fronts and a cobalt niche."""
    m = model("cabinet_a")
    W, D, z0, z1, t = 1.9, 0.46, 0.14, 0.66, 0.026
    h, zc = z1 - z0, (z0 + z1) / 2
    m.box((W - 0.3, D - 0.12, z0 + 0.01), (0, 0.02, (z0 + 0.01) / 2), mat=ALU, r=0.004)
    ribbon(m, closed_loop(W - t, h - t, 0.03, z0 + t / 2, 3), D, t)
    m.box((W - 0.04, 0.012, h - 0.04), (0, D / 2 - 0.012, zc), mat=LAC, r=0)
    f = -D / 2 + 0.02
    for x, w in ((-0.61, 0.62), (0.62, 0.6)):               # closed bodies behind the fronts
        m.box((w, D - 0.05, h - 2 * t), (x, 0.0, zc), mat=LAC, col=GAP, r=0)
    fronts(m, -W / 2 + t + 0.002, f, zc, (0.615,), h - 2 * t - 0.006)
    for k in (-1, 1):
        fronts(m, 0.322, f, zc + k * (h - 2 * t) / 4, (0.6,), (h - 2 * t) / 2 - 0.006)
    x0, x1 = -0.302, 0.318                                 # niche with a shelf
    for x in (x0, x1):
        m.box((0.014, D - 0.03, h - 2 * t), (x, 0, zc), mat=LAC, col=COBALT, r=0.002)
    m.box((x1 - x0 - 0.01, 0.01, h - 2 * t), (0.008, D / 2 - 0.022, zc), mat=LAC, col=COBALT, r=0)
    m.box((x1 - x0 - 0.01, D - 0.05, 0.014), (0.008, 0, zc), mat=ALU, r=0.002)
    stack(m, -0.1, -0.12, zc + 0.007, 3, 0.26, 0.19, cols=BOOKS)
    m.box((0.28, 0.2, 0.05), (0.08, -0.05, z0 + t + 0.025), mat="paint", col="#23272e", r=0.008, seg=2)      # media box
    m.box((0.01, 0.003, 0.01), (0.19, -0.1505, z0 + t + 0.025), mat="paint", col="#dfe8ff", r=0)
    surfaces(m, [(-0.7, 0, z1), (-0.35, 0.05, z1), (0, -0.05, z1), (0.35, 0.05, z1), (0.7, 0, z1)])
    return m


def cabinet_b():
    """Locker tower: offset push fronts in white, grey, aluminium and cobalt."""
    m = model("cabinet_b")
    W, D, z0, z1, t = 1.0, 0.44, 0.06, 1.2, 0.024
    m.box((W - 0.1, D - 0.08, z0 + 0.01), (0, 0.01, (z0 + 0.01) / 2), mat=ALU, r=0.004)
    m.box((W, D - 0.004, z1 - z0), (0, 0.002, (z0 + z1) / 2), mat=LAC, r=0.006, seg=2)
    iw = W - 2 * t
    m.box((iw, 0.004, z1 - z0 - 2 * t), (0, -D / 2 + 0.002, (z0 + z1) / 2), mat=LAC, col=GAP, r=0)
    z = z1 - t
    for h, parts in ((0.27, ((0.62, None), (0.38, COBALT))), (0.41, ((0.38, None), (0.62, None))), (0.41, ((0.62, GREY), (0.38, "alu")))):
        fronts(m, -iw / 2, -D / 2, z - h / 2, [p * iw for p, _ in parts], h - 0.006, cols=[c for _, c in parts])
        z -= h + 0.0005
    for x, zz in ((0.06, 0.945), (0.17, 0.945), (-0.16, 0.86), (-0.06, 0.86), (0.06, 0.45), (0.17, 0.45)):      # push dots
        m.cyl(0.008, 0.004, (x, -D / 2 - 0.018, zz), AXIS["y"], n=10, bev=0.001, mat=ALU, col="#8b929b")
    surfaces(m, [(-0.3, 0, z1), (0, 0.04, z1), (0.3, -0.03, z1)])
    return m


# ---------- lamps ----------
def floor_lamp_a():
    """LED line: a leaning aluminium blade with light along its whole edge."""
    m = model("floor_lamp_a")
    m.cyl(0.15, 0.024, (0, 0, 0.012), n=32, bev=0.005, mat=LAC)
    with m.at((0.05, 0, 0.02), (0, -7, 0)):
        m.box((0.026, 0.034, 1.68), (0, 0, 0.84), mat=ALU, r=0.004)
        m.box((0.014, 0.012, 1.5), (0, -0.018, 0.9), mat=LED, r=0.003, jitter=0)
        m.box((0.032, 0.04, 0.05), (0, 0, 0.025), mat=LAC, r=0.005)
        m.box((0.03, 0.038, 0.016), (0, 0, 1.68), mat=LAC, r=0.004)
        m.anchor("light_anchor", (0, -0.08, 1.05))
    return m


def floor_lamp_b():
    """Halo: a large white hoop with an LED strip inside, on a block foot."""
    m = model("floor_lamp_b")
    R, z = 0.38, 1.26
    m.box((0.3, 0.22, 0.04), (0, 0, 0.02), mat=LAC, r=0.008, seg=2)
    m.box((0.022, 0.022, z - R - 0.02), (0, 0, (z - R + 0.02) / 2 + 0.01), mat=ALU, r=0.004)
    m.box((0.05, 0.05, 0.05), (0, 0, z - R - 0.008), mat=ALU, r=0.006)
    with m.at((0, 0, z), (90, 0, 0)):
        prof = [(R - 0.016, -0.022), (R - 0.005, -0.026), (R + 0.004, -0.022), (R + 0.004, 0.022), (R - 0.005, 0.026), (R - 0.016, 0.022), (R - 0.016, -0.022)]
        m.lathe(prof, n=48, mat=LAC)
        m.lathe([(R - 0.015, 0.015), (R - 0.022, 0.012), (R - 0.022, -0.012), (R - 0.015, -0.015)], n=48, mat=LED, jitter=0)
    m.anchor("light_anchor", (0, 0, z))
    return m


def desk_lamp_a():
    """Slim LED bar on a post, white slab foot."""
    m = model("desk_lamp_a", ("desk",))
    m.box((0.2, 0.12, 0.016), (0, 0.03, 0.008), mat=LAC, r=0.005, seg=2)
    m.box((0.014, 0.014, 0.4), (0.07, 0.05, 0.21), mat=ALU, r=0.003)
    m.cyl(0.013, 0.03, (0.07, 0.05, 0.385), AXIS["y"], n=14, mat=ALU)
    m.box((0.46, 0.028, 0.014), (-0.07, 0.025, 0.385), mat=LAC, r=0.004)
    m.box((0.42, 0.018, 0.005), (-0.07, 0.025, 0.3765), mat=LED, r=0.0015, jitter=0)
    m.box((0.05, 0.03, 0.016), (0.14, 0.025, 0.385), mat=ALU, r=0.004)
    m.cyl(0.008, 0.003, (-0.06, 0.0, 0.017), n=12, bev=0.001, mat=ALU)
    m.anchor("light_anchor", (-0.07, 0.0, 0.33))
    return m


def desk_lamp_b():
    """Tilted light disc balanced on a white cylinder."""
    m = model("desk_lamp_b", ("desk",))
    m.cyl(0.05, 0.1, (0, 0.05, 0.05), n=24, bev=0.006, mat=LAC)
    m.cyl(0.0515, 0.006, (0, 0.05, 0.02), n=24, bev=0.001, mat=ALU)
    m.cyl(0.007, 0.16, (0, 0.05, 0.17), n=10, mat=ALU)
    m.ball(0.014, (0, 0.05, 0.25), n=10, rings=6, mat=ALU)
    with m.at((0, 0.03, 0.262), (38, 0, 0)):
        m.lathe([(0, -0.008), (0.122, -0.008), (0.13, -0.002), (0.13, 0.008), (0.12, 0.014), (0, 0.014)], n=36, mat=LAC)
        m.lathe([(0, 0.012), (0.106, 0.012), (0.104, 0.0165), (0, 0.0165)], n=32, mat=LED, jitter=0)
        m.anchor("light_anchor", (0, 0, 0.1))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/modern_white/modern_white.glb": models}
