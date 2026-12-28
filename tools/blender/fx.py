"""Small floating icons, about 0.26 m tall, origin at the bottom centre, front to -Y.
The sheet of paper has real size and its origin where a hand holds it."""
import math

from kit import Model, mat

MATS = {
    "icon": mat("#ffffff", None, rough=0.3, coat=0.6),            # colour from the vertices
    "primary": mat("#ffffff", None, rough=0.3, coat=0.6),
    "sheet": mat("#fbf8f0", None, rough=0.85, double=True),
}
YELLOW, RED, GREEN, BLUE = "#ffb21f", "#ff4a36", "#23c36a", "#3f8bff"


def model(name, typ="icon"):
    return Model(name, typ, [], None, MATS)


def stroke(m, pts, r, col, closed=False):
    """Fat round line with ball ends."""
    m.tube(pts, r, n=12, mat="primary", col=col, closed=closed, cap=False, jitter=0)
    if not closed:
        for p in (pts[0], pts[-1]):
            m.ball(r, p, n=12, rings=8, mat="primary", col=col, jitter=0)


def curve(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), 0, cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def question():
    m = model("question_a")
    stroke(m, curve(0, 0.185, 0.058, 170, -50, 14) + [(0.012, 0, 0.112), (0.0, 0, 0.085)], 0.0235, YELLOW)
    m.ball(0.0275, (0, 0, 0.0275), n=14, rings=10, mat="primary", col=YELLOW, jitter=0)
    return m


def exclamation():
    m = model("exclamation_a")
    m.lathe([(0, 0.083), (0.014, 0.086), (0.021, 0.097), (0.036, 0.215), (0.034, 0.238), (0.02, 0.255), (0, 0.26)], n=16, mat="primary", col=RED, jitter=0)
    m.ball(0.0275, (0, 0, 0.0275), n=14, rings=10, mat="primary", col=RED, jitter=0)
    return m


def thought():
    m = model("thought_a")
    for x, z, r in ((0, 0.16, 0.085), (-0.085, 0.15, 0.06), (0.085, 0.15, 0.062), (-0.045, 0.205, 0.062), (0.05, 0.208, 0.058)):
        m.ball(r, (x, 0, z), n=14, rings=9, mat="primary", col="#ffffff", scale=(1, 0.55, 1), jitter=0)
    m.ball(0.024, (-0.075, 0, 0.066), n=12, rings=8, mat="primary", col="#ffffff", scale=(1, 0.7, 1), jitter=0)
    m.ball(0.014, (-0.105, 0, 0.014), n=10, rings=6, mat="primary", col="#ffffff", scale=(1, 0.8, 1), jitter=0)
    for x in (-0.05, 0, 0.05):
        m.ball(0.0145, (x, -0.046 if x == 0 else -0.043, 0.158), n=10, rings=6, mat="icon", col="#5b6474", scale=(1, 0.6, 1), jitter=0)
    return m


def spinner():
    """Eight fading beads; turn the node `ring` around its Z axis (glTF)."""
    m = model("spinner_a")
    m.moving("ring", (0, 0, 0.13))
    for i in range(8):
        a, t = math.tau * i / 8, i / 7
        col = "#%02x%02x%02x" % tuple(int(c + (w - c) * (1 - t) * 0.8) for c, w in zip((0x3F, 0x8B, 0xFF), (235, 240, 250)))
        m.ball(0.013 + 0.012 * t, (0.1 * math.cos(-a), 0, 0.13 + 0.1 * math.sin(-a)), n=12, rings=8, mat="primary", col=col, jitter=0)
    return m


def check():
    m = model("check_a")
    m.lathe([(0, -0.02), (0.112, -0.02), (0.124, -0.012), (0.128, 0), (0.124, 0.012), (0.112, 0.02), (0, 0.02)], (0, 0, 0.128), (90, 0, 0), n=32, mat="primary", col=GREEN, jitter=0)
    m.tube([(-0.055, -0.024, 0.128), (-0.017, -0.024, 0.09), (0.06, -0.024, 0.17)], 0.0145, n=10, mat="primary", col="#ffffff", jitter=0)
    return m


def paper():
    """A4 sheet, slightly curled, printed front. Origin = lower edge, where the hand holds it."""
    m = Model("paper_a", "paper", ["desk"], None, MATS)
    w, h, n = 0.21, 0.297, 6
    bend = lambda x, z: 0.018 * (x / (w / 2)) ** 2 + 0.05 * (z / h) ** 2
    V = [(x, bend(x, z), z) for z in (h * j / n for j in range(n + 1)) for x in (w * (i / 4 - 0.5) for i in range(5))]
    F = [(j * 5 + i, j * 5 + i + 1, j * 5 + i + 6, j * 5 + i + 5) for j in range(n) for i in range(4)]
    m.add(V, F, "sheet", None, None, jitter=0)

    def bar(x0, x1, z0, z1, col):
        P, k = [], 4
        for i in range(k + 1):
            x = x0 + (x1 - x0) * i / k
            P += [(x, bend(x, z0) - 0.0012, z0), (x, bend(x, z1) - 0.0012, z1)]
        m.add(P, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(k)], "sheet", col, None, jitter=0)

    bar(-0.08, 0.02, 0.255, 0.27, "#3f6fd0")
    for i in range(6):
        bar(-0.08, 0.08 if i % 3 != 2 else 0.03, 0.222 - i * 0.018, 0.2275 - i * 0.018, "#9aa0aa")
    for i, q in enumerate((0.03, 0.05, 0.04, 0.066)):
        bar(-0.07 + i * 0.038, -0.045 + i * 0.038, 0.03, 0.03 + q, ("#ff7a4a", "#23b58a", "#4488ff", "#ffb21f")[i])
    return m


FILES = {"fx/fx.glb": lambda: [question(), exclamation(), thought(), spinner(), check(), paper()]}


def models():
    return [m for f in FILES.values() for m in f()]
