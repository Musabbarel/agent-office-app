"""Small modelling kit for Agent Office, on top of bpy.

Blender space while modelling: Z up, metres, FRONT FACES -Y, floor at z = 0.
(The exporter turns this into glTF space: Y up, front +Z.)
Wall items: back plane at y = 0, model extends to -y, origin at centre of back.
Desk / shelf / sill items: origin at the centre of the underside.

    m = Model("desk_a", type="desk", placement=["floor"])
    m.box((1.8, .9, .04), (0, 0, .73), mat="primary")
    m.anchor("seat_anchor", (0, -.75, .46), yaw=180)

`loc` is always the CENTRE of a primitive, except where noted.
`rot` is in degrees, XYZ order. `col` is an sRGB hex tint stored as vertex colour.
"""
import math
import random
import zlib

import bpy  # noqa: I001  (bpy must load before bmesh)
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector


# ---------- colour ----------
def lin(c):
    """'#rrggbb' (sRGB) -> linear RGB tuple."""
    c = c.lstrip("#")
    v = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v)


# ---------- materials ----------
def mat(color="#ffffff", tex=None, tile=1.0, rough=1.0, metal=0.0, nrm=1.0, **kw):
    """Material description. `tex` names a set in assets/textures; `tile` is its
    size in metres (number or (u, v)), or None when the UVs are already 0..1.
    With a texture, rough and metal multiply the *_orm map.
    Extra keys: emit (hex), emit_strength, emit_tex, alpha, double (two sided),
    coat (clearcoat 0..1), color_only (texture set has only a colour map)."""
    return dict(color=color, tex=tex, tile=tile, rough=rough, metal=metal, nrm=nrm, **kw)


# Shared materials. A file may override or extend these.
LIB = {
    "wood": mat("#8a5230", "wood", 1.0),
    "metal": mat("#25262a", "metal", 1.0, metal=0.75),
    "brass": mat("#c08a3e", "metal", 1.0, rough=0.75, metal=1.0),
    "chrome": mat("#c9ccd2", "metal", 1.0, rough=0.5, metal=1.0),
    "metalwork": mat("#ffffff", "metal", 1.0, rough=0.7, metal=1.0),   # any metal, `col`
    "woodwork": mat("#ffffff", "wood", 1.0),                           # any wood, `col`
    "leather": mat("#7c3f26", "leather", 0.5),
    "fabric": mat("#ffffff", "fabric", 0.25),
    "paint": mat("#ffffff", "plaster", 1.0),            # colour comes from `col`
    "gloss": mat("#ffffff", None, rough=0.22),           # glazed / hard plastic, `col`
    "leaf": mat("#ffffff", "leaf", None, double=True),   # `col`; UV 0..1 per leaf
    "soil": mat("#3a271c", "plaster", 0.3),
    "paper": mat("#f4f0e6", "plaster", 1.0, double=True),
    "glass": mat("#cfe0e4", None, rough=0.06, alpha=0.16, double=True),
    "bulb": mat("#fff1d6", None, rough=0.4, emit="#ffd9a0", emit_strength=6.0),
    "led": mat("#0c1512", None, rough=0.4, emit="#8dffd0", emit_strength=3.0),
    "screen": mat("#05070c", None, rough=0.25, emit="#ffffff", emit_strength=1.3,
                  emit_tex="screen_code"),
    "screen_board": mat("#05070c", None, rough=0.3, emit="#ffffff", emit_strength=1.2,
                        emit_tex="screen_board"),
}


def xf(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return (Matrix.Translation(loc) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
            @ Matrix.Diagonal((*scale, 1)))


class Model:
    def __init__(self, name, type, placement, style=None, mats=None, seed=None):
        self.name, self.type, self.placement, self.style = name, type, placement, style
        self.mats = {**LIB, **(mats or {})}
        self.rng = random.Random(zlib.crc32(name.encode()) if seed is None else seed)
        self.v, self.f, self.uv, self.col, self.mi, self.nrm = [], [], [], [], [], []
        self.slots, self.anchors, self.flat = [], [], []
        self.part, self.parts, self.pivots = "mesh", [], {"mesh": (0, 0, 0)}
        self.stack = [Matrix.Identity(4)]

    # -- transforms: with m.at(loc, rot): ... places a whole sub-assembly
    def at(self, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        model, M = self, xf(loc, rot, scale)

        class Ctx:
            def __enter__(s):
                model.stack.append(model.stack[-1] @ M)

            def __exit__(s, *a):
                model.stack.pop()

        return Ctx()

    def anchor(self, name, loc, yaw=0):
        """Named empty. yaw 0 = faces the front (-Y); 180 = faces the back."""
        self.anchors.append((name, self.stack[-1] @ xf(loc, (0, 0, yaw))))

    def moving(self, name, pivot):
        """Following geometry becomes its own node `name` with its origin at pivot
        (door leaves, lids). moving("mesh", (0, 0, 0)) returns to the main mesh."""
        self.part = name
        self.pivots.setdefault(name, tuple(self.stack[-1] @ Vector(pivot)))

    # -- raw geometry
    def add(self, V, F, mat, col=None, uv=None, M=None, jitter=0.04, flat=False, grain=None, nrm=None):
        """V: vertices, F: faces (index tuples, counter-clockwise from outside),
        uv: per-corner list matching F, or None for box projection in metres.
        grain: axis 0/1/2 that texture U follows (default: longest side).
        nrm: per-corner normals matching F, to shade light geometry like a denser original."""
        if mat not in self.mats:
            raise KeyError(f"{self.name}: unknown material {mat}")
        d = self.mats[mat]
        if mat not in self.slots:
            self.slots.append(mat)
        V = np.asarray(V, float)
        base = sum(len(a) for a in self.v)
        T = self.stack[-1] @ (M or Matrix.Identity(4))
        flip = T.determinant() < 0
        A = np.array(T)
        tint = np.array(lin(col) if col else (1, 1, 1))
        if jitter:
            tint = np.clip(tint * (1 + self.rng.uniform(-jitter, jitter) * 2 - jitter), 0, 1)
        if uv is None:
            tile = d["tile"] or 1.0
            tu, tv = tile if isinstance(tile, (tuple, list)) else (tile, tile)
            ext = V.max(0) - V.min(0)
            g = int(np.argmax(ext)) if grain is None else grain
            ou, ov = (self.rng.random(), self.rng.random()) if d["tex"] else (0, 0)
            uv = []
            for f in F:
                p = V[list(f)]
                n = np.cross(p[1] - p[0], p[2] - p[0]) if len(f) == 3 else np.cross(p[2] - p[0], p[3] - p[1])
                ax = int(np.argmax(np.abs(n)))
                r = [a for a in (0, 1, 2) if a != ax]
                if r[1] == g:
                    r = r[::-1]
                uv.append(np.stack([p[:, r[0]] / tu + ou, p[:, r[1]] / tv + ov], -1))
        self.v.append(V @ A[:3, :3].T + A[:3, 3])
        k = self.slots.index(mat)
        N3 = np.linalg.inv(A[:3, :3])          # normals: inverse transpose, as row vectors
        for i, (f, u) in enumerate(zip(F, uv)):
            f, u = list(f), list(u)
            n = [tuple(np.asarray(q, float) @ N3) for q in nrm[i]] if nrm is not None else [(0.0, 0.0, 0.0)] * len(f)
            if flip:
                f, u, n = f[::-1], u[::-1], n[::-1]
            self.nrm.extend(n)
            self.f.append([i + base for i in f])
            self.uv.extend((float(a), float(b)) for a, b in u)
            self.col.extend([(*tint, 1.0)] * len(f))
            self.mi.append(k)
            self.flat.append(flat)
            self.parts.append("screen" if mat == "screen" else self.part)

    def _bm(self, bm, mat, col, M, **kw):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.verts.index_update()
        self.add([v.co[:] for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], mat, col, M=M, **kw)
        bm.free()

    # -- primitives
    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0), mat="paint", col=None, r=0.006, seg=1, **kw):
        """Box with rounded edges. r = 0 gives a plain 12-triangle box."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((*size, 1)))
        r = min(r, min(size) * 0.49)
        if r > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=0.5, affect="EDGES")
        self._bm(bm, mat, col, xf(loc, rot), **kw)

    def lathe(self, profile, loc=(0, 0, 0), rot=(0, 0, 0), n=20, mat="paint", col=None, scale=(1, 1, 1), **kw):
        """Turn [(radius, z), ...] (bottom to top along the outside) around Z.
        `loc` is where profile z = 0 sits. Radius 0 closes the shape."""
        V, rows = [], []
        for r, z in profile:
            if r <= 1e-6:
                rows.append([len(V)])
                V.append((0, 0, z))
            else:
                rows.append(list(range(len(V), len(V) + n)))
                V += [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z) for i in range(n)]
        F, uv = [], []
        tile = self.mats[mat]["tile"] or 1.0
        tu, tv = tile if isinstance(tile, (tuple, list)) else (tile, tile)
        R = max(p[0] for p in profile)
        around = max(1, round(2 * math.pi * R / tu)) if self.mats[mat]["tile"] else 1
        s = [0]
        for a, b in zip(profile, profile[1:]):
            s.append(s[-1] + math.dist(a, b))
        for k in range(len(rows) - 1):
            a, b, va, vb = rows[k], rows[k + 1], s[k] / tv, s[k + 1] / tv
            if len(a) == 1 and len(b) == 1:
                continue
            for i in range(n):
                j, u0, u1 = (i + 1) % n, i / n * around, (i + 1) / n * around
                if len(a) == 1:
                    F.append((a[0], b[j], b[i])), uv.append([(u0, va), (u1, vb), (u0, vb)])
                elif len(b) == 1:
                    F.append((a[i], a[j], b[0])), uv.append([(u0, va), (u1, va), (u0, vb)])
                else:
                    F.append((a[i], a[j], b[j], b[i])), uv.append([(u0, va), (u1, va), (u1, vb), (u0, vb)])
        self.add(V, F, mat, col, uv, xf(loc, rot, scale), **kw)

    def cyl(self, r, h, loc=(0, 0, 0), rot=(0, 0, 0), r2=None, n=20, bev=0.004, mat="paint", col=None, **kw):
        """Cylinder / cone (r2 = top radius), centred on loc, axis Z."""
        r2 = r if r2 is None else r2
        b = min(bev, h * 0.45, max(min(r, r2), 1e-4) * 0.6)
        p = [(0, -h / 2), (max(r - b, 0), -h / 2), (r, -h / 2 + b), (r2, h / 2 - b), (max(r2 - b, 0), h / 2), (0, h / 2)]
        self.lathe(p, loc, rot, n, mat, col, **kw)

    def ball(self, r, loc=(0, 0, 0), rot=(0, 0, 0), n=16, rings=8, mat="paint", col=None, scale=(1, 1, 1), **kw):
        p = [(r * math.sin(math.pi * i / rings) if 0 < i < rings else 0, -r * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
        self.lathe(p, loc, rot, n, mat, col, scale, **kw)

    def tube(self, pts, r, n=8, mat="metal", col=None, closed=False, cap=True, **kw):
        """Round tube through pts. r is a number or a per-point list."""
        P = [Vector(p) for p in pts]
        N = len(P)
        rad = [r] * N if isinstance(r, (int, float)) else list(r)
        T = []
        for i in range(N):
            a = P[i - 1] if (i or closed) else P[i]
            b = P[(i + 1) % N] if (i < N - 1 or closed) else P[i]
            T.append((b - a).normalized())
        ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
        x = T[0].cross(ref).normalized()
        V, L, s = [], [], 0
        for i in range(N):
            if i:
                x = (T[i - 1].rotation_difference(T[i]) @ x)
                x = (x - T[i] * x.dot(T[i])).normalized()
                s += (P[i] - P[i - 1]).length
            y = T[i].cross(x)
            L.append(s)
            V += [P[i] + (x * math.cos(2 * math.pi * k / n) + y * math.sin(2 * math.pi * k / n)) * rad[i] for k in range(n)]
        F, uv = [], []
        tile = self.mats[mat]["tile"] or 1.0
        t = tile[0] if isinstance(tile, (tuple, list)) else tile
        for i in range(N if closed else N - 1):
            j = (i + 1) % N
            u0, u1 = L[i] / t, (L[j] if j else L[i] + (P[0] - P[i]).length) / t
            for k in range(n):
                q = (k + 1) % n
                F.append((i * n + k, i * n + q, j * n + q, j * n + k))
                uv.append([(u0, k / n), (u0, (k + 1) / n), (u1, (k + 1) / n), (u1, k / n)])
        if cap and not closed:
            F.append(tuple(range(n))[::-1]), uv.append([(0, 0)] * n)
            F.append(tuple(range((N - 1) * n, N * n))), uv.append([(0, 0)] * n)
        self.add([v[:] for v in V], F, mat, col, uv, **kw)

    def rod(self, a, b, r, **kw):
        self.tube([a, b], r, **kw)

    def prism(self, pts, h, loc=(0, 0, 0), rot=(0, 0, 0), mat="paint", col=None, r=0.004, seg=1, **kw):
        """Extrude a 2D outline [(x, y), ...] by h along +Z (from loc), rounded edges."""
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
        e = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(bm, vec=(0, 0, h), verts=[g for g in e["geom"] if isinstance(g, bmesh.types.BMVert)])
        if r > 0:
            ed = [x for x in bm.edges if abs(x.verts[0].co.z - x.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=ed, offset=min(r, h * 0.45), segments=seg, profile=0.5, affect="EDGES")
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        self._bm(bm, mat, col, xf(loc, rot), **kw)

    def cushion(self, size, loc=(0, 0, 0), rot=(0, 0, 0), mat="fabric", col=None, n=7, soft=0.45, **kw):
        """Soft pillow, thickness along local Z. soft: 0.2 = blocky .. 0.6 = puffy."""
        w, d, h = size
        g = [math.sin((i / n - 0.5) * math.pi) for i in range(n + 1)]
        V, F, idx = [], [], {}
        for s in (1, -1):
            for i, a in enumerate(g):
                for j, b in enumerate(g):
                    rim = i in (0, n) or j in (0, n)
                    if rim and s < 0:
                        idx[s, i, j] = idx[1, i, j]
                        continue
                    z = max((1 - a**4) * (1 - b**4), 0) ** soft
                    idx[s, i, j] = len(V)
                    V.append((a * w / 2 * (1 - 0.07 * b * b), b * d / 2 * (1 - 0.07 * a * a), s * z * h / 2))
            for i in range(n):
                for j in range(n):
                    q = (idx[s, i, j], idx[s, i + 1, j], idx[s, i + 1, j + 1], idx[s, i, j + 1])
                    F.append(q if s > 0 else q[::-1])
        self.add(V, F, mat, col, None, xf(loc, rot), **kw)

    def leaf(self, base, tip, width, droop=0.15, fold=0.15, seg=5, shape=0.45, mat="leaf", col="#4f8a3a", **kw):
        """Curved leaf from base to tip. shape = where it is widest (0..1),
        droop bends it down, fold raises both halves (fractions of length/width)."""
        a, b = Vector(base), Vector(tip)
        d = b - a
        L = d.length
        side = d.cross(Vector((0, 0, 1)))
        side = side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))
        up = side.cross(d).normalized()
        V, F, uv = [], [], []
        e = math.log(0.5) / math.log(shape)
        for i in range(seg + 1):
            t = i / seg
            w = width / 2 * max(math.sin(math.pi * t**e), 0.04) ** 0.8
            c = a + d * t + up * (4 * t * (1 - t) * droop * L * 0.5) - Vector((0, 0, droop * L * t * t * 0.6))
            V += [c - side * w + up * fold * w, c, c + side * w + up * fold * w]
            if i:
                k, t0 = 3 * i, (i - 1) / seg
                for o, u in ((0, 0), (1, 0.5)):
                    F.append((k - 3 + o, k - 2 + o, k + 1 + o, k + o))
                    uv.append([(u, t0), (u + 0.5, t0), (u + 0.5, t), (u, t)])
        self.add([v[:] for v in V], F, mat, col, uv, **kw)

    def quad(self, w, h, loc=(0, 0, 0), rot=(0, 0, 0), mat="screen", col=None, **kw):
        """Flat upright picture facing the front (-Y), UV 0..1."""
        V = [(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)]
        self.add(V, [(0, 1, 2, 3)], mat, col, [[(0, 0), (1, 0), (1, 1), (0, 1)]], xf(loc, rot), jitter=0, **kw)

    # -- few materials = few draw calls
    def merge(self, src, dst):
        """Move all faces of one material to another; the colour goes into the vertices."""
        a, b = lin(self.mats[src]["color"]), lin(self.mats[dst]["color"])
        if dst not in self.slots:
            self.slots.append(dst)
        s, d, c = self.slots.index(src), self.slots.index(dst), 0
        for i, f in enumerate(self.f):
            if self.mi[i] == s:
                self.mi[i] = d
                for j in range(c, c + len(f)):
                    v = self.col[j]
                    self.col[j] = (*(min(v[k] * a[k] / max(b[k], 1e-3), 1) for k in range(3)), 1.0)
            c += len(f)

    def used(self):
        n = {}
        for f, k in zip(self.f, self.mi):
            n[self.slots[k]] = n.get(self.slots[k], 0) + len(f) - 2
        return n

    def slim(self, limit=3):
        """Merge look-alike materials until the model has at most `limit` (one draw call each)."""
        METAL, MATT = {"brass", "chrome", "metal", "coping", "frame"}, {"gloss", "matte", "paper", "card", "cork", "soil", "paint", "skirting", "sill"}
        WOOD, SOFT = {"wood", "spruce", "bark"}, {"hide", "fabric", "leather"}

        def group(names, dst):
            for n in sorted(names & set(self.used())):
                if n != dst:
                    self.merge(n, dst)

        def smallest(names):
            u = self.used()
            return min(names & set(u), key=u.get, default=None)

        def into(names, dst, need=None):
            n = smallest(names)
            if n and (need or dst) in self.used():
                self.merge(n, dst)

        steps = [lambda: group(METAL, "metalwork") if len(METAL & set(self.used())) > 1 else None,
                 lambda: group(MATT, "paint") if MATT & set(self.used()) else None,
                 lambda: group(WOOD, "woodwork") if len(WOOD & set(self.used())) > 1 else None,
                 lambda: into(SOFT, "paint"), lambda: into(SOFT, "paint"),
                 lambda: into({"bulb"}, "shade"),
                 lambda: into({"led"}, "paint", "screen"),
                 lambda: into(METAL | {"metalwork"}, "paint"),
                 lambda: into(METAL | {"metalwork"}, "secondary"), lambda: into(METAL | {"metalwork"}, "secondary"),
                 lambda: into({"paint"}, "primary")]
        for step in steps:
            if len(self.used()) <= limit:
                break
            step()
        return self

    # -- result
    @property
    def tris(self):
        return sum(len(f) - 2 for f in self.f)

    def size(self):
        V = np.concatenate(self.v)
        return V.min(0), V.max(0)

    def build(self, origin=(0, 0, 0)):
        """Create the Blender objects: empty `name` > meshes + anchors.
        Faces with the material `screen` become a separate mesh named `screen`."""
        self.slim()
        root = bpy.data.objects.new(self.name, None)
        root.location = origin
        col = bpy.context.scene.collection
        col.objects.link(root)
        V = np.concatenate(self.v)
        starts = np.cumsum([0] + [len(f) for f in self.f])
        for part in sorted(set(self.parts)):
            pivot = np.array(self.pivots.get(part, (0, 0, 0)))
            keep = [i for i, p in enumerate(self.parts) if p == part]
            used = sorted({v for i in keep for v in self.f[i]})
            re = {v: i for i, v in enumerate(used)}
            loops = [c for i in keep for c in range(starts[i], starts[i + 1])]
            me = bpy.data.meshes.new(f"{self.name}|{part}")
            me.from_pydata((V[used] - pivot).tolist(), [], [[re[v] for v in self.f[i]] for i in keep])
            slots = sorted({self.mi[i] for i in keep})
            for k in slots:
                me.materials.append(blender_material(self.slots[k], self.mats[self.slots[k]]))
            me.polygons.foreach_set("material_index", [slots.index(self.mi[i]) for i in keep])
            me.uv_layers.new(name="UVMap").data.foreach_set("uv", [x for c in loops for x in self.uv[c]])
            ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
            ca.data.foreach_set("color", [x for c in loops for x in self.col[c]])
            me.polygons.foreach_set("use_smooth", [not self.flat[i] for i in keep])
            me.set_sharp_from_angle(angle=math.radians(48))
            ob = bpy.data.objects.new(f"{self.name}|{part}", me)
            col.objects.link(ob)
            ob.parent = root
            ob.location = pivot
            if any(any(self.nrm[c]) for c in loops):
                me.normals_split_custom_set([self.nrm[c] for c in loops])      # (0, 0, 0) = automatic
            elif not all(self.flat[i] for i in keep):
                mod = ob.modifiers.new("wn", "WEIGHTED_NORMAL")
                mod.keep_sharp = True
        for n, M in self.anchors:
            e = bpy.data.objects.new(f"{self.name}|{n}", None)
            e.empty_display_size = 0.1
            col.objects.link(e)
            e.parent = root
            e.matrix_local = M
        return root

    def record(self, file):
        lo, hi = self.size()
        s = hi - lo
        return dict(name=f"{file.rsplit('/', 1)[0]}/{self.name}", file=file, node=self.name, type=self.type,
                    style=self.style, variation=self.name.rsplit("_", 1)[1],
                    size=[round(float(s[0]), 3), round(float(s[2]), 3), round(float(s[1]), 3)],
                    triangles=self.tris, placement=self.placement, anchors=[a for a, _ in self.anchors])


def blender_material(name, d):
    """Plain Blender material: factors only. Textures are attached to the .glb by
    glb.py, so that all files share the images in assets/textures."""
    for m in bpy.data.materials:
        if m.get("kit") == name + repr(d):
            return m
    m = bpy.data.materials.new(name)
    m["kit"] = name + repr(d)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*lin(d["color"]), 1)
    b.inputs["Roughness"].default_value = d["rough"]
    b.inputs["Metallic"].default_value = d["metal"]
    m.use_backface_culling = not d.get("double")
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lathe_blob(m, r, loc, radius, col, n=8, flat=0.9, mat="paint"):
    """Lumpy low-poly ball for far-away foliage and hills."""
    rings, V, F = 5, [(0, 0, -radius * flat)], []
    for i in range(1, rings):
        a = math.pi * i / rings
        o = r.random()
        for j in range(n):
            q = radius * r.uniform(0.84, 1.14)
            t = 2 * math.pi * (j + o) / n
            V.append((q * math.sin(a) * math.cos(t), q * math.sin(a) * math.sin(t), -q * flat * math.cos(a)))
    V.append((0, 0, radius * flat))
    for j in range(n):
        k = (j + 1) % n
        F.append((0, 1 + k, 1 + j))
        for i in range(rings - 2):
            a, b = 1 + i * n, 1 + (i + 1) * n
            F.append((a + j, a + k, b + k, b + j))
        e = 1 + (rings - 2) * n
        F.append((e + j, e + k, len(V) - 1))
    m.add(V, F, mat, col, None, Matrix.Translation(loc), jitter=0.08)
