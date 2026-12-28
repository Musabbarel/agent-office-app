"""Procedural, seamless PBR texture sets -> assets/textures/*.webp

Every set starts from a height map. The normal and occlusion maps are derived
from that height map, so surfaces look carved while the web models stay light.
Colour maps marked "neutral" are near-white detail maps: the model's material
colour (primary / secondary / accent ...) tints them, so any palette works.

Channels of *_orm: R = ambient occlusion, G = roughness, B = metalness.
Run: python textures.py [name ...]
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "../../assets/textures"))


# ---------- helpers ----------
def noise(n, beta=2.0, seed=0, stretch=(1, 1), lo=0):
    """Seamless fractal noise in 0..1. stretch=(x, y) elongates features."""
    rng = np.random.default_rng(seed)
    f = np.fft.fft2(rng.standard_normal((n, n)))
    fy = np.fft.fftfreq(n)[:, None] * n * stretch[1]
    fx = np.fft.fftfreq(n)[None, :] * n * stretch[0]
    r = np.sqrt(fx**2 + fy**2)
    amp = np.where(r > lo, 1.0 / np.maximum(r, 1) ** (beta / 2 + 0.5), 0)
    amp[0, 0] = 0
    v = np.real(np.fft.ifft2(f * amp))
    v = (v - v.mean()) / (v.std() + 1e-9)
    return np.clip(v * 0.2 + 0.5, 0, 1)


def blur(a, r):
    n0, n1 = a.shape
    fy, fx = np.fft.fftfreq(n0)[:, None], np.fft.fftfreq(n1)[None, :]
    g = np.exp(-2 * (np.pi * r) ** 2 * (fx**2 + fy**2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normal_map(h, strength, aspect=1.0):
    """OpenGL-style (+Y up) normal map, as glTF expects."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength * aspect
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def occlusion(h, r, k):
    return np.clip(1 - np.maximum(blur(h, r) - h, 0) * k, 0, 1)


def mix(a, b, t):
    return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def rgb(*c):
    return np.array(c, float) / 255


def save(name, a, size=None, q=88):
    a = np.clip(a, 0, 1)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, -1)
    im = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
    if size and size != im.size[0]:
        im = im.resize((size, size), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, name + ".webp"), quality=q, method=5)


def orm(ao, rough, metal=0.0):
    ao, rough = np.broadcast_arrays(ao, rough)
    return np.stack([ao, rough, np.full_like(ao, metal)], -1)


def grid(n):
    v = (np.arange(n) + 0.5) / n
    return np.meshgrid(v, v)


# ---------- surfaces ----------
def brick():
    """Tile 1.5 x 1.2 m: 6 bricks x 16 rows, running bond."""
    n, cols, rows = 2048, 6, 16
    x, y = grid(n)
    wob = (noise(n, 1.6, 1) - 0.5) * 0.004
    row = np.floor(y * rows).astype(int)
    u = x * cols + (row % 2) * 0.5 + wob * cols
    col = np.floor(u).astype(int) % cols
    fx, fy = (u - np.floor(u)) * 0.25, (y * rows - row) * 0.075  # metres
    ex, ey = np.minimum(fx, 0.25 - fx), np.minimum(fy, 0.075 - fy)
    edge = np.minimum(ex, ey) + (noise(n, 1.0, 2) - 0.5) * 0.006
    face = smooth(0.0035, 0.0085, edge)
    rng = np.random.default_rng(7)
    lift = rng.random((rows, cols))[row, col]
    tone = rng.random((rows, cols))[row, col]
    dark = rng.random((rows, cols))[row, col]
    fine, big = noise(n, 0.8, 3), noise(n, 2.0, 4)
    pits = smooth(0.66, 0.8, noise(n, 1.0, 5))
    h = face * (0.75 + 0.25 * lift) + (fine - 0.5) * 0.22 - pits * face * 0.25
    c = mix(rgb(150, 52, 30), rgb(205, 84, 48), tone)
    c = mix(c, rgb(98, 36, 27), smooth(0.8, 0.95, dark) * 0.85)
    c = c * (0.78 + 0.44 * big)[..., None] * (0.85 + 0.3 * fine)[..., None]
    mortar = rgb(104, 72, 60) * (0.8 + 0.4 * fine)[..., None]
    c = mortar * (1 - face[..., None]) + c * face[..., None]
    save("brick_color", c)
    save("brick_normal", normal_map(h, 5.0, 1.0), 1024)
    save("brick_orm", orm(occlusion(h, 9, 1.0), 0.95 - 0.16 * face * big), 1024)


def _wood_height(n, seed):
    streak = noise(n, 1.6, seed, (14, 1))
    fibre = noise(n, 0.6, seed + 1, (40, 1))
    x, y = grid(n)
    warp = noise(n, 3.0, seed + 2, (5, 1))
    rings = 0.5 + 0.5 * np.sin(2 * np.pi * (y * 7 + (warp - 0.5) * 9))
    return 0.45 * streak + 0.25 * fibre + 0.3 * rings, fibre


def wood():
    """Neutral wood grain along U. Tile 1 x 1 m."""
    n = 1024
    g, fibre = _wood_height(n, 11)
    g = (g - g.min()) / (g.max() - g.min())
    pores = smooth(0.62, 0.78, fibre)
    v = 0.66 + 0.34 * g - 0.16 * pores
    c = np.stack([v, v * 0.985, v * 0.96], -1)
    save("wood_color", c)
    h = g * 0.5 - pores * 0.5
    save("wood_normal", normal_map(h, 1.6))
    save("wood_orm", orm(1 - pores * 0.15, 0.42 + 0.22 * (1 - g) + 0.1 * pores))


def herringbone():
    """Wood floor. Tile 1 x 1 m, planks 0.125 x 0.5 m; coloured."""
    n, k = 2048, 4
    x, y = grid(n)
    gx, gy = x * 2 * k, y * 2 * k
    i, j = np.floor(gx).astype(int), np.floor(gy).astype(int)
    d = (i - j) % (2 * k)
    hor = d < k
    along = np.where(hor, d + gx - i, (2 * k - 1 - d) + gy - j)
    across = np.where(hor, gy - j, gx - i)
    si = np.where(hor, i - d, i) % (2 * k)
    sj = np.where(hor, j, j - (2 * k - 1 - d)) % (2 * k)
    ident = si * 8 + sj + hor * 64
    rng = np.random.default_rng(5)
    tone, off = rng.random(128)[ident], rng.random((128, 2))[ident]
    grain, _ = _wood_height(1024, 31)
    grain = (grain - grain.min()) / (grain.max() - grain.min())
    a = ((along * 0.125 + off[..., 0]) % 1 * 1023).astype(int)
    b = ((across * 0.125 + off[..., 1]) % 1 * 1023).astype(int)
    g = grain[b, a]
    e = np.minimum(np.minimum(across, 1 - across), np.minimum(along, k - along)) * 0.125
    face = smooth(0.0004, 0.0028, e)
    c = mix(rgb(112, 58, 28), rgb(176, 102, 54), tone * 0.65 + g * 0.35)
    c *= (0.72 + 0.4 * g)[..., None] * (0.35 + 0.65 * face)[..., None]
    save("herringbone_color", c, 1024)
    h = face + g * 0.12 + tone * 0.1
    save("herringbone_normal", normal_map(h, 1.6), 1024)
    save("herringbone_orm", orm(0.6 + 0.4 * face, 0.34 + 0.2 * (1 - g) + 0.2 * (1 - face)), 1024)


def concrete():
    """Polished concrete. Tile 3 x 3 m with saw cuts every 1 m."""
    n = 2048
    x, y = grid(n)
    big, mid, fine = noise(n, 2.4, 21), noise(n, 1.4, 22), noise(n, 0.2, 23)
    ex = np.minimum((x * 3) % 1, 1 - (x * 3) % 1)
    ey = np.minimum((y * 3) % 1, 1 - (y * 3) % 1)
    joint = 1 - smooth(0.002, 0.006, np.minimum(ex, ey))
    slab = np.random.default_rng(3).random((3, 3))[(y * 3).astype(int), (x * 3).astype(int)]
    v = 0.63 + 0.13 * (big - 0.5) + 0.2 * (mid - 0.5) + 0.06 * (fine - 0.5) + 0.03 * (slab - 0.5)
    v = v * (1 - 0.6 * joint)
    save("concrete_color", np.stack([v * 1.03, v * 0.985, v * 0.94], -1))
    h = mid * 0.25 + fine * 0.05 - joint
    save("concrete_normal", normal_map(h, 1.2), 1024)
    save("concrete_orm", orm(1 - 0.5 * joint, 0.3 + 0.2 * big + 0.12 * mid + 0.4 * joint), 1024)


def planks():
    """Plank floor, coloured. Tile 1.5 x 1.5 m: 10 boards along U, joints staggered."""
    n, rows = 2048, 10
    x, y = grid(n)
    r = np.floor(y * rows).astype(int)
    rng = np.random.default_rng(17)
    shift = rng.random(rows)[r]
    u = (x + shift) % 1
    tone, o1, o2 = rng.random(rows * 2), rng.random(rows * 2), rng.random(rows * 2)
    k = r * 2 + (u > 0.5)
    g = _wood_height(1024, 37)[0]
    g = (g - g.min()) / (g.max() - g.min())
    a = (((x * 1.5) + o1[k]) % 1 * 1023).astype(int)
    b = (((y * 1.5) + o2[k]) % 1 * 1023).astype(int)
    g = g[b, a]
    ey = np.minimum((y * rows) % 1, 1 - (y * rows) % 1) * 0.15
    ex = np.minimum(np.minimum(u, 1 - u), np.abs(u - 0.5)) * 1.5
    face = smooth(0.0006, 0.0034, np.minimum(ex, ey))
    c = mix(rgb(158, 108, 66), rgb(206, 158, 104), tone[k] * 0.6 + g * 0.4)
    c *= (0.76 + 0.34 * g)[..., None] * (0.35 + 0.65 * face)[..., None]
    save("planks_color", c)
    save("planks_normal", normal_map(face + g * 0.12, 1.8), 1024)
    save("planks_orm", orm(0.6 + 0.4 * face, 0.42 + 0.2 * (1 - g) + 0.2 * (1 - face)), 1024)


def tiles():
    """Neutral glazed tiles, 5 x 5 per texture. Tile 1 m = floor, 0.5 m = kitchen wall."""
    n, k = 1024, 5
    x, y = grid(n)
    i, j = np.floor(x * k).astype(int), np.floor(y * k).astype(int)
    tone = np.random.default_rng(8).random((k, k))[j, i]
    e = np.minimum(np.minimum((x * k) % 1, 1 - (x * k) % 1), np.minimum((y * k) % 1, 1 - (y * k) % 1))
    face = smooth(0.012, 0.045, e)
    f = noise(n, 2.0, 95)
    v = (0.84 + 0.12 * tone + 0.08 * (f - 0.5)) * (0.5 + 0.5 * face)
    save("tiles_color", v)
    save("tiles_normal", normal_map(face + 0.12 * f, 2.2))
    save("tiles_orm", orm(0.6 + 0.4 * face, 0.22 + 0.55 * (1 - face) + 0.1 * f))


def city():
    """Lit windows of a city at dusk: colour and emission. 16 x 16 windows."""
    n, k = 512, 16
    x, y = grid(n)
    rng = np.random.default_rng(6)
    i, j = np.floor(x * k).astype(int), np.floor(y * k).astype(int)
    lit = (rng.random((k, k)) > 0.5)[j, i] * (0.4 + 0.6 * rng.random((k, k)))[j, i]
    u, v = (x * k) % 1, (y * k) % 1
    win = (u > 0.26) & (u < 0.76) & (v > 0.16) & (v < 0.82)
    save("city_glow_color", np.where(win, lit, 0)[..., None] * rgb(255, 196, 120))
    save("city_color", np.where(win, 0.55, 0.9 + 0.1 * noise(n, 1.6, 96)))


def leather():
    """Neutral leather grain. Tile 0.5 x 0.5 m."""
    n = 1024
    rng = np.random.default_rng(9)
    from scipy.spatial import cKDTree
    p = rng.random((3800, 2))
    pp = np.concatenate([p + [a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)])
    x, y = grid(n)
    d, _ = cKDTree(pp).query(np.stack([x, y], -1).reshape(-1, 2), k=2)
    cell = (d[:, 1] - d[:, 0]).reshape(n, n) * 61
    cell = smooth(0, 0.55, cell)
    big = noise(n, 2.4, 41)
    h = cell * 0.5 + big * 0.5
    v = 0.74 + 0.2 * cell + 0.25 * (big - 0.5)
    save("leather_color", v)
    save("leather_normal", normal_map(h, 1.7))
    save("leather_orm", orm(0.85 + 0.15 * cell, 0.42 + 0.2 * (1 - cell) + 0.25 * (big - 0.5)))


def fabric():
    """Neutral woven cloth. Tile 0.25 x 0.25 m."""
    n, k = 1024, 48
    x, y = grid(n)
    u, v = x * k, y * k
    over = (np.floor(u) + np.floor(v)) % 2
    a, b = np.sin(np.pi * (u % 1)), np.sin(np.pi * (v % 1))
    h = np.where(over > 0, a * (0.6 + 0.4 * b), b * (0.6 + 0.4 * a))
    f = noise(n, 1.4, 51)
    save("fabric_color", 0.62 + 0.3 * h + 0.1 * (f - 0.5))
    save("fabric_normal", normal_map(h, 1.3))
    save("fabric_orm", orm(0.7 + 0.3 * h, 0.9 + 0.1 * (1 - h)))


def metal():
    """Neutral powder-coated metal with light scuffs. Tile 1 x 1 m."""
    n = 1024
    big, fine = noise(n, 2.2, 61), noise(n, 0.1, 62)
    scratch = smooth(0.74, 0.86, noise(n, 0.7, 63, (30, 1)))
    save("metal_color", 0.84 + 0.2 * (big - 0.5) + 0.14 * scratch)
    save("metal_normal", normal_map(fine * 0.35 - scratch * 0.3, 0.7))
    save("metal_orm", orm(np.ones((n, n)), 0.4 + 0.4 * (big - 0.5) + 0.12 * scratch, 1.0))


def plaster():
    """Neutral fine-grained matt surface: paint, pots, card. Tile 1 x 1 m."""
    n = 1024
    big, fine = noise(n, 2.0, 71), noise(n, 0.7, 72)
    save("plaster_color", 0.88 + 0.16 * (big - 0.5) + 0.1 * (fine - 0.5))
    save("plaster_normal", normal_map(fine * 0.5 + big * 0.5, 1.5))
    save("plaster_orm", orm(np.ones((n, n)), 0.62 + 0.4 * (big - 0.5)))


def leaf():
    """Neutral leaf: U across (midrib at 0.5), V from stem to tip."""
    n = 512
    x, y = grid(n)
    y = 1 - y
    a = np.abs(x - 0.5)
    mid = np.exp(-((a / 0.018) ** 2))
    side = np.abs(((y - a * 0.9) * 9) % 1 - 0.5)
    vein = np.exp(-((side / 0.055) ** 2)) * smooth(0.5, 0.1, a) * 0.8
    v = np.maximum(mid, vein)
    f = noise(n, 1.6, 81)
    t = 0.72 + 0.3 * (f - 0.5)
    c = np.stack([t + 0.28 * v, t + 0.2 * v, t + 0.12 * v], -1)
    save("leaf_color", c)
    save("leaf_normal", normal_map(-v + 0.2 * f, 1.6))
    save("leaf_orm", orm(1 - 0.2 * v, 0.42 + 0.3 * (f - 0.5)))


# ---------- rugs, art, screens ----------
def _rug(name, W, H, draw):
    """Rug art on a coarse knot grid, then knots and pile on top."""
    im = Image.new("RGB", (W, H))
    draw(ImageDraw.Draw(im), W, H)
    n = 1024
    a = np.asarray(im.resize((n, n), Image.NEAREST), float) / 255
    x, y = grid(n)
    knot = np.sin(np.pi * ((x * W) % 1)) * np.sin(np.pi * ((y * H) % 1))
    f, g = noise(n, 1.8, 91), noise(n, 0.3, 92)
    a = a * (0.72 + 0.3 * knot + 0.35 * (f - 0.5) + 0.2 * (g - 0.5))[..., None]
    save(name + "_color", a)
    save(name + "_normal", normal_map(knot * 0.7 + g * 0.6, 1.6))


def rug_kilim():
    navy, red, cream, rust = (58, 27, 34), (134, 36, 34), (214, 184, 142), (186, 84, 46)

    def draw(d, W, H):
        d.rectangle([0, 0, W, H], fill=navy)
        d.rectangle([5, 5, W - 6, H - 6], fill=cream)
        d.rectangle([7, 7, W - 8, H - 8], fill=red)
        for i in range(12, W - 8, 12):
            for yy in (13, H - 14):
                d.polygon([(i - 4, yy), (i, yy - 4), (i + 4, yy), (i, yy + 4)], fill=cream)
                d.polygon([(i - 2, yy), (i, yy - 2), (i + 2, yy), (i, yy + 2)], fill=navy)
        for i in range(24, H - 18, 12):
            for xx in (13, W - 14):
                d.polygon([(xx - 4, i), (xx, i - 4), (xx + 4, i), (xx, i + 4)], fill=cream)
                d.polygon([(xx - 2, i), (xx, i - 2), (xx + 2, i), (xx, i + 2)], fill=navy)
        d.rectangle([20, 20, W - 21, H - 21], fill=cream)
        d.rectangle([22, 22, W - 23, H - 23], fill=navy)
        for r, yy in enumerate(range(32, H - 26, 11)):
            for xx in range(32 + (r % 2) * 7, W - 26, 14):
                c = rust if (r + xx // 14) % 3 else cream
                d.polygon([(xx - 3, yy), (xx, yy - 3), (xx + 3, yy), (xx, yy + 3)], fill=c)
        cx, cy = W // 2, H // 2
        for s, c in ((58, cream), (54, red), (42, cream), (39, navy), (26, rust), (15, cream), (11, red)):
            d.polygon([(cx - s, cy), (cx, cy - int(s * 0.72)), (cx + s, cy), (cx, cy + int(s * 0.72))], fill=c)

    _rug("rug_kilim", 256, 176, draw)


def rug_stripe():
    cols = [(34, 36, 58), (172, 50, 50), (214, 196, 172), (44, 46, 70), (196, 76, 66),
            (30, 30, 46), (206, 186, 160), (150, 40, 44)]
    wid = [26, 30, 12, 34, 22, 40, 16, 30]

    def draw(d, W, H):
        x, i = 0, 0
        while x < W:
            w = wid[i % 8]
            d.rectangle([x, 0, x + w, H], fill=cols[i % 8])
            if w > 24:
                for yy in range(4, H, 10):
                    m = x + w // 2
                    d.polygon([(m - 3, yy), (m, yy - 3), (m + 3, yy), (m, yy + 3)], fill=cols[(i + 2) % 8])
            x += w
            i += 1

    _rug("rug_stripe", 256, 176, draw)


def art():
    for name, seed in (("art_arches", 1), ("art_shapes", 2)):
        im = Image.new("RGB", (1024, 1365), (236, 224, 204))
        d = ImageDraw.Draw(im)
        if seed == 1:
            for i, c in enumerate([(35, 42, 62), (196, 88, 52), (226, 162, 84), (90, 116, 104), (236, 224, 204)]):
                r = 400 - i * 78
                d.pieslice([512 - r, 760 - r, 512 + r, 760 + r], 180, 360, fill=c)
                d.rectangle([512 - r, 758, 512 + r, 1130], fill=c)
            d.ellipse([690, 130, 860, 300], fill=(196, 88, 52))
        else:
            d.rectangle([0, 0, 1024, 1365], fill=(38, 44, 60))
            d.ellipse([170, 210, 780, 820], fill=(214, 108, 62))
            d.polygon([(120, 1240), (520, 520), (930, 1240)], fill=(232, 208, 172))
            d.rectangle([600, 330, 860, 980], fill=(84, 122, 118))
            for i in range(6):
                d.line([(140, 120 + i * 22), (880, 120 + i * 22)], fill=(232, 208, 172), width=5)
        save(name + "_color", np.asarray(im.resize((512, 512), Image.LANCZOS), float) / 255)


def screens():
    rng = np.random.default_rng(4)
    pal = [(116, 196, 255), (255, 170, 110), (150, 226, 150), (214, 160, 255), (190, 200, 214)]
    im = Image.new("RGB", (512, 320), (18, 24, 38))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 90, 320], fill=(26, 34, 52))
    for i in range(12):
        d.rectangle([12, 16 + i * 22, 30 + int(rng.integers(20, 50)), 22 + i * 22], fill=(76, 92, 122))
    for r in range(20):
        x = 108 + int(rng.integers(0, 4)) * 16
        for _ in range(int(rng.integers(1, 6))):
            w = int(rng.integers(14, 70))
            d.rectangle([x, 14 + r * 15, min(x + w, 500), 20 + r * 15], fill=pal[int(rng.integers(5))])
            x += w + 8
            if x > 480:
                break
    save("screen_code_color", np.asarray(im.resize((512, 512)), float) / 255)
    im = Image.new("RGB", (512, 320), (20, 34, 66))
    d = ImageDraw.Draw(im)
    d.rectangle([24, 22, 230, 40], fill=(236, 242, 255))
    for i in range(5):
        y = 76 + i * 46
        d.ellipse([26, y, 48, y + 22], fill=pal[i])
        d.rectangle([64, y + 2, 64 + int(rng.integers(90, 170)), y + 9], fill=(214, 224, 246))
        d.rectangle([64, y + 14, 64 + int(rng.integers(50, 120)), y + 19], fill=(104, 128, 176))
        d.rounded_rectangle([300, y + 2, 480, y + 18], 8, fill=(38, 58, 102))
        d.rounded_rectangle([300, y + 2, 320 + int(rng.integers(20, 150)), y + 18], 8, fill=pal[i])
    save("screen_board_color", np.asarray(im.resize((512, 512)), float) / 255)


ALL = [brick, wood, herringbone, planks, tiles, concrete, city, leather, fabric, metal, plaster, leaf,
       rug_kilim, rug_stripe, art, screens]

if __name__ == "__main__":
    want = sys.argv[1:]
    for f in ALL:
        if not want or f.__name__ in want:
            f()
            print("texture set", f.__name__, flush=True)
