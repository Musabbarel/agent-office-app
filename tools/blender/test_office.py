"""Test office: assembles the exported models and renders them from the app's angle.
python test_office.py <out.png> [width] [samples]        (run build_all.py first)
The city, the facade below the floor and the lights are only for this picture.
"""
import glob
import math
import os
import random
import sys

import kit
import agents
import bpy
import numpy as np
from mathutils import Matrix, Vector

from glb import ROOT
from kit import lin, xf
from preview import cycles, iso_camera, light

PLAIN = os.path.join(ROOT, "build", "plain")
W, D = 14.0, 11.0
LIB, SCENE = {}, None
BASE = 0.0         # floor level for desk()


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, import_shading="NORMALS")
    return [o for o in bpy.data.objects if o not in before]


def fix_materials():
    """Multiply vertex colours in, like three.js does, where the importer has not done it."""
    for m in bpy.data.materials:
        if not m.node_tree or m.name.startswith("~") or any(n.type in ("ATTRIBUTE", "VERTEX_COLOR") for n in m.node_tree.nodes):
            continue
        nt = m.node_tree
        b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not b:
            continue
        s = b.inputs["Base Color"]
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.name = "vc"
        x = nt.nodes.new("ShaderNodeMix")
        x.data_type, x.blend_type = "RGBA", "MULTIPLY"
        x.inputs[0].default_value = 1
        if s.links:
            nt.links.new(s.links[0].from_socket, x.inputs[6])
        else:
            x.inputs[6].default_value = s.default_value
        nt.links.new(vc.outputs[0], x.inputs[7])
        nt.links.new(x.outputs[2], s)


def load_library(style="industrial_loft"):
    """Everything except agents, cat and the other furniture styles (their node names repeat)."""
    for f in glob.glob(PLAIN + "/**/*.glb", recursive=True):
        if "/agents/" in f or "office_cat" in f or ("/furniture/" in f and f"/{style}/" not in f):
            continue
        for o in load(f):
            if o.parent is None:
                LIB[o.name] = o
    for o in bpy.data.objects:
        for c in list(o.users_collection):
            c.objects.unlink(o)


def put(name, x=0, y=0, rot=0, z=0, M=None, scale=1):
    """Instance a model; returns its anchors as {name: world matrix}."""
    M = M or xf((x, y, z), (0, 0, rot), (scale,) * 3)
    src, out = LIB[name], {}
    for c in src.children:
        A = M @ c.matrix_local
        if c.type == "MESH":
            o = bpy.data.objects.new(name, c.data)
            o.matrix_world = A
            SCENE.objects.link(o)
        else:
            out[c.name.split(".")[0]] = A
    if "light_anchor" in out:
        lamp(out["light_anchor"].translation, 14 if name != "desk_lamp_a" else 4)
    return out


def on(name, A, rot=0, dx=0, dy=0):
    p = A.translation
    r = A.to_euler().z
    q = p + Matrix.Rotation(r, 3, "Z") @ Vector((dx, dy, 0))
    return put(name, M=Matrix.Translation(q) @ Matrix.Rotation(r + math.radians(rot), 4, "Z"))


def lamp(p, watts, color=(1, 0.72, 0.42), r=0.08):
    l = bpy.data.lights.new("lamp", "POINT")
    l.energy, l.color, l.shadow_soft_size = watts, color, r
    o = bpy.data.objects.new("lamp", l)
    o.location = p
    SCENE.objects.link(o)


def agent(body, clip, frame, M, pose=None):
    """Rig + body in the pose of one clip frame, attached the way the app does it."""
    objs = load(f"{PLAIN}/agents/agent_rig.glb") + load(f"{PLAIN}/agents/body_{body}.glb")
    rig = next(o for o in objs if o.type == "ARMATURE")
    ad = rig.animation_data
    for t in list(ad.nla_tracks):
        ad.nla_tracks.remove(t)
    if pose:
        ad.action = None
        agents.Poser(rig).key(1, **pose)
        frame = 1
    else:
        act = next(a for a in bpy.data.actions if a.name.split(".")[0].split("_agent")[0] == clip)
        ad.action = act
        if ad.action_slot is None:
            ad.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    P = rig.matrix_world @ rig.pose.bones["body"].matrix @ rig.data.bones["body"].matrix_local.inverted() @ rig.matrix_world.inverted()
    for o in objs:
        if o.type != "MESH" or o.name.startswith("Icosphere"):
            continue
        skinned = any(m.type == "ARMATURE" for m in o.modifiers)
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        n = bpy.data.objects.new("agent", me)
        n.matrix_world = M @ (Matrix.Identity(4) if skinned else P) @ o.matrix_world
        SCENE.objects.link(n)
    for o in objs:
        bpy.data.objects.remove(o)


def sit(A, clip, frame, body, dx=0):
    """Agent on a seat anchor; clips are made for a 0.46 m seat."""
    agent(body, clip, frame, A @ Matrix.Translation((dx, 0, -agents.SEAT)))


# ---------- shell ----------
def walls():
    def run(seq, M):
        x, n, out = 0.5, 0, []
        for s in seq:
            w = {"w": 2.0, "e": 0.5, "s": 0.5}[s]
            name = {"w": "brick_window_a", "e": "brick_end_a" if M == back else "brick_end_b"}.get(s) or f"brick_straight_{'abc'[n % 3]}"
            n += s == "s"
            c = x + w / 2
            A = put(name, M=M(c))
            if s == "w":
                put("loft_grid_a", M=A["window_anchor"])
                out.append(A)
            x += w
        return out

    back = lambda c: xf((c, 0, 0))
    left = lambda c: xf((0, -c, 0), (0, 0, 90))
    put("brick_corner_a")
    return run("sswssswssswsssssse", back), run("swssswsssssssse", left)


def floors():
    for i in range(int(W)):
        for j in range(int(D)):
            boss = i < 5 and j < 4
            name = "herringbone_a" if boss else f"polished_concrete_{'abc'[(i + 2 * j) % 3]}"
            put(name, i + 0.5, -j - 0.5, 0 if boss else 90 * ((i * 7 + j * 3) % 4))


def glass(x0, y0, x1, y1, doors=()):
    """Row of 0.5 m panels; a door replaces two panels at the given index."""
    L = math.hypot(x1 - x0, y1 - y0)
    a = math.atan2(y1 - y0, x1 - x0)
    n, i = round(L / 0.5), 0
    while i < n:
        w = 2 if i in doors else 1
        t = (i + w / 2) * 0.5
        put("dark_door_a" if w == 2 else "dark_panel_a", x0 + math.cos(a) * t, y0 + math.sin(a) * t, math.degrees(a))
        i += w
    for x, y in ((x0, y0), (x1, y1)):
        put("dark_corner_a", x, y)


# ---------- render-only surroundings ----------
def city():
    rng = np.random.default_rng(6)
    n = 16
    lit = rng.random((n, n))
    px = np.zeros((n * 8, n * 8, 4), np.float32)
    px[..., 3] = 1
    for i in range(n):
        for j in range(n):
            if lit[i, j] > 0.45:
                px[i * 8 + 2:i * 8 + 7, j * 8 + 2:j * 8 + 6, :3] = np.array([1.0, 0.72, 0.4]) * (0.35 + 0.65 * rng.random())
    im = bpy.data.images.new("windows", n * 8, n * 8)
    im.pixels.foreach_set(px.ravel())
    m = bpy.data.materials.new("~city")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin("#6a4458"), 1)
    b.inputs["Roughness"].default_value = 0.9
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image, t.interpolation = im, "Closest"
    m.node_tree.links.new(t.outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.9
    roof = bpy.data.materials.new("~roof")
    roof.use_nodes = True
    roof.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*lin("#7a5060"), 1)
    rnd = random.Random(3)
    for i in range(-14, 15):
        for j in range(-14, 15):
            x, y = 7 + i * 4.6 + rnd.uniform(-.7, .7), -5.5 + j * 4.6 + rnd.uniform(-.7, .7)
            if -6 < x < W + 6 and -D - 6 < y < 6:
                continue
            w, d, h = rnd.uniform(2.3, 3.3), rnd.uniform(2.3, 3.3), rnd.uniform(6, 17)
            box((w, d, h), (x, y, -34 + h / 2), m, roof, 5.0)
            box((0.9, 0.9, 0.7), (x + rnd.uniform(-1, 1), y, -34 + h + 0.35), roof, roof)
    box((400, 400, 1), (0, 0, -34.5), roof, roof)
    brick = bpy.data.materials["brick"].copy()                 # darker outside, like the reference
    brick.name = "~facade"
    p = next(n for n in brick.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"]
    dark = brick.node_tree.nodes.new("ShaderNodeHueSaturation")
    dark.inputs["Saturation"].default_value, dark.inputs["Value"].default_value = 0.8, 0.3
    brick.node_tree.links.new(p.links[0].from_socket, dark.inputs["Color"])
    brick.node_tree.links.new(dark.outputs[0], p)
    box((W + 0.3, D + 0.3, 6), (W / 2, -D / 2, -3.12), brick, bpy.data.materials["coping"], (1.5, 1.2))
    box((W + 0.6, D + 0.6, 0.22), (W / 2, -D / 2, -0.23), bpy.data.materials["coping"], bpy.data.materials["coping"])
    glow = bpy.data.materials.new("~glow")
    glow.use_nodes = True
    g = glow.node_tree.nodes["Principled BSDF"]
    g.inputs["Emission Color"].default_value = (1, 0.72, 0.38, 1)
    g.inputs["Emission Strength"].default_value = 1.6
    fr = bpy.data.materials["frame"]
    for k in range(7):
        facade_window(1 + k * 2, -D - 0.15, 0, glow, fr)
    for k in range(5):
        facade_window(W + 0.15, -1.3 - k * 2.1, 90, glow, fr)


def facade_window(x, y, rot, glow, fr):
    M = xf((x, y, -2.3), (0, 0, rot))
    box((1.05, 0.04, 1.9), (0, 0, 0), glow, glow, M=M)
    for i in range(5):
        box((0.05, 0.09, 1.95), (-0.525 + i * 0.2625, -0.01, 0), fr, fr, M=M)
    for i in range(6):
        box((1.1, 0.08, 0.05), (0, -0.01, -0.95 + i * 0.38), fr, fr, M=M)
    box((1.35, 0.3, 0.1), (0, -0.05, -1.02), bpy.data.materials["coping"], bpy.data.materials["coping"], M=M)


def box(size, loc, side, top, tile=1.0, M=None):
    s = Vector(size) / 2
    V = [(a * s.x, b * s.y, c * s.z) for c in (-1, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    F = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
    me = bpy.data.meshes.new("box")
    me.from_pydata(V, [], F)
    me.materials.append(side)
    me.materials.append(top)
    me.polygons[4].material_index = 1
    tu, tv = tile if isinstance(tile, tuple) else (tile, tile)
    uv = me.uv_layers.new(name="UVMap").data
    for p in me.polygons:
        for l in p.loop_indices:
            v = V[me.loops[l].vertex_index]
            a = v[0] if abs(p.normal.y) > 0.5 or abs(p.normal.z) > 0.5 else v[1]
            uv[l].uv = (a / tu, (v[1] if abs(p.normal.z) > 0.5 else v[2]) / tv)
    c = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    c.data.foreach_set("color", [1.0] * (len(me.loops) * 4))
    o = bpy.data.objects.new("box", me)
    o.matrix_world = (M or Matrix.Identity(4)) @ Matrix.Translation(loc)
    SCENE.objects.link(o)


# ---------- furnishing ----------
def desk(name, x, y, rot, seed, chair, who=None, clip="write", frame=0, lamp_name=None):
    r = random.Random(seed)
    A = put(name, x, y, rot, BASE)
    if "monitor_anchor" in A:
        on("monitor_a", A["monitor_anchor"], r.uniform(-6, 6))
    on("keyboard_a", A["keyboard_anchor"])
    S = [v for k, v in sorted(A.items()) if k.startswith("surface") and v.translation.z > BASE + 0.7]
    r.shuffle(S)
    items = ["papers_a", "mug_a", "pencil_cup_a", "succulent_a", "headphones_a", "book_stack_a"]
    for s, i in zip(S, items[:len(S)]):
        on(i, s, r.uniform(-25, 25))
    c = A["seat_anchor"]
    away = 0 if who else 0.12
    seat = put(chair, M=c @ Matrix.Translation((0, away, -agents.SEAT)) @ Matrix.Rotation(0 if who else r.uniform(-0.6, 0.6), 4, "Z"))
    if who:
        sit(seat["seat_anchor"], clip, frame, who)
    return A


def furnish(back, left):
    wall = lambda n, x, z: put(n, x, -0.15, 0, z)
    lwall = lambda n, y, z: put(n, 0.15, y, 90, z)
    # lead office, in the corner
    put("kilim_a", 2.7, -2.35, 0, 0.001, scale=0.86)
    A = desk("desk_lead_a", 2.6, -2.1, 180, 3, "office_chair_a")
    put("armchair_b", 3.5, -3.55, 150)
    put("fiddle_leaf_a", 0.75, -0.75)
    lwall("framed_arches_a", -0.85, 2.2)
    wall("framed_shapes_a", 0.95, 2.2)
    lwall("wall_lamp_a", -0.45, 2.75)
    put("cabinet_a", 4.2, -0.45, 0)
    put("cardboard_boxes_a", 0.75, -3.4, 60)
    glass(5, -0.15, 5, -4.15)
    glass(0.15, -4.15, 5.15, -4.15, doors=(6,))
    # meeting room
    put("stripe_a", 2.6, -7.6, 90, 0.001, scale=1.18)
    T = put("meeting_table_a", 2.6, -7.6, 90)
    who = {1: ("google", "sit_idle", 20), 2: ("anthropic", "write", 13), 4: ("openai", "sit_idle", 70), 5: ("anthropic", "sit_idle", 118), 7: ("google", "write", 31)}
    C = sorted((k for k in T if k.startswith("chair")), key=lambda k: int(k.split("_")[1]))
    for i, k in enumerate(C):
        s = put("meeting_chair_a", M=T[k])
        if i in who:
            b, c, f = who[i]
            sit(s["seat_anchor"], c, f, b)
    S = [v for k, v in sorted(T.items()) if k.startswith("surface")]
    for i, s in enumerate(S):
        on(["papers_a", "laptop_a", "mug_a", "papers_a", "mug_a", "laptop_a", "book_stack_a", "succulent_a"][i % 8], s, 35 * i)
    lwall("wall_screen_a", -8.6, 1.75)
    agent("anthropic", None, 1, xf((0.75, -6.55, 0), (0, 0, 48)),
          pose=dict(rot=(-3, 5, 0), hands=[(0.44, -0.2, 0.62), (-0.60, 0.02, 0.98)], feet=[(0.11, -0.03, 0.058), (-0.09, 0.02, 0.058)], look=(-0.008, 0.004)))
    put("monstera_a", 0.8, -10.2, 20)
    put("palm_a", 4.1, -10.15, 70, scale=0.8)
    glass(5.15, -4.65, 5.15, -10.65, doors=(2,))
    # work area
    put("kilim_a", 9.3, -2.95, 0, 0.001, scale=1.5)
    for i, x in enumerate((7.5, 9.35, 11.2)):
        desk("desk_a" if i != 1 else "desk_b", x, -2.42, 180, 10 + i, "office_chair_b" if i != 1 else "office_chair_a",
             [None, "openai", "google"][i], "write", 9 * i)
        desk("desk_b" if i != 1 else "desk_a", x, -3.36, 0, 20 + i, "office_chair_a" if i != 1 else "office_chair_b",
             ["anthropic", None, None][i], "write", 22)
    put("printer_a", 5.75, -0.65)
    put("floor_lamp_b", 5.7, -1.6)
    wall("pin_board_a", 7.75, 1.75)
    wall("wall_clock_a", 11.0, 2.6)
    wall("framed_shapes_a", 11.0, 1.75)
    wall("neon_idea_code_a", 12.45, 2.65)
    put("bookshelf_a", 12.3, -0.42)
    put("server_rack_a", 13.5, -0.75)
    put("monstera_a", 13.2, -2.2, 40)
    put("paper_bin_a", 12.6, -3.6)
    put("backpack_a", 12.45, -4.3, 30)
    put("palm_a", 6.1, -5.35, 15, scale=0.95)
    glass(8.0, -5.65, 13.5, -5.65, doors=(3,))
    # lounge
    put("kilim_a", 9.9, -8.2, 0, 0.001, scale=1.12)
    F = put("sofa_a", 9.9, -6.65)
    sit(F["seat_anchor_2"], "sit_idle", 100, "openai")
    on("cushion_a", F["seat_anchor_3"], 12, 0.12, 0.16)
    K = put("coffee_table_a", 9.9, -8.1)
    S = [v for k, v in sorted(K.items()) if k.startswith("surface") and v.translation.z > 0.3]
    for s, n in zip(S, ("book_stack_a", "mug_a", "laptop_a")):
        on(n, s, 20)
    put("armchair_a", 7.55, -8.3, 80)
    put("armchair_b", 12.2, -8.5, -75)
    put("floor_lamp_a", 7.7, -6.6, 0)
    put("side_table_a", 11.75, -6.75)
    put("arcade_a", 5.85, -6.6, 90)
    put("olive_tree_a", 6.1, -9.9)
    put("umbrella_stand_a", 5.75, -8.6)
    put("fern_a", 6.75, -7.1)
    put("guitar_a", 11.4, -10.2, -20)
    put("pouf_a", 9.0, -10.2)
    put("pouf_a", 9.75, -10.4, 40, scale=0.92)
    put("book_stack_a", 12.0, -10.0, 30)
    put("robot_vacuum_a", 12.9, -9.6)
    put("palm_a", 13.0, -7.1, 120, scale=0.85)
    put("fern_a", 13.3, -10.4)
    agent("google", "walk", 5, xf((7.3, -9.6, 0), (0, 0, 60)))
    # window sills and shelves
    small = ["succulent_a", "mug_a", "book_stack_a", "succulent_a", "pencil_cup_a", "succulent_a"]
    for i, w in enumerate(back + left):
        for j in (1, 2, 3):
            if (i * 3 + j) % 4:
                on(small[(i * 2 + j) % 6], w[f"surface_{j}"], 40 * j + i * 20)
    for M in (xf((4.3, -0.15, 2.3)), xf((7.75, -0.15, 2.75)), xf((0.15, -3.6, 2.4), (0, 0, 90))):
        A = put("wall_shelf_a", M=M)
        on("pothos_a", A["surface_1"])
        on("book_stack_a", A["surface_3"], 10)


def lighting():
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    b = w.node_tree.nodes["Background"]
    b.inputs[0].default_value = (*lin("#8d6f96"), 1)
    b.inputs[1].default_value = 0.7
    light("SUN", 13, (54, 0, 150), (1, 0.68, 0.42), 0.015)      # low evening sun through the back windows
    light("SUN", 1.8, (38, 0, 40), (1, 0.84, 0.72), 0.7)         # soft fill from the camera side


def render(out, width=1000, samples=48, center=(7, -5.5, 0.1), span=20.5):
    s = cycles(width, int(width * 0.841), samples, out)
    iso_camera(center, span)
    s.view_settings.view_transform = "Khronos PBR Neutral"      # = NeutralToneMapping in three.js
    s.view_settings.exposure = 0.05
    bpy.ops.render.render(write_still=True)


def assemble():
    global SCENE
    kit.reset()
    SCENE = bpy.context.scene.collection
    load_library()
    floors()
    b, l = walls()
    furnish(b, l)
    city()
    lighting()
    fix_materials()


if __name__ == "__main__":
    assemble()
    a = sys.argv[2:]
    if "only" not in a:
        render(sys.argv[1], *(int(x) for x in a[:2]))
    for name, c, span in (("meeting", (2.4, -7.6, 0.7), 6.2), ("desks", (9.4, -2.9, 0.7), 6.6), ("lounge", (9.6, -8.4, 0.5), 7.5)):
        if name in a[2:]:
            render(sys.argv[1].replace(".png", f"_{name}.png"), int(a[0]), int(a[1]), c, span)
