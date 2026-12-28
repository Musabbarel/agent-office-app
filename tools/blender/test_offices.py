"""Three complete test offices in different styles, built only from the exported models.
python test_offices.py <garden|waterside|city> <out.png> [width] [samples] [x y z span]      (run build_all.py first)
The railing, posts and slab of the upper floor and the lights are only for the picture.
"""
import math
import random
import sys

import test_office as T
import agents
import cat
import kit
import bpy
from mathutils import Matrix, Vector

from kit import lin, xf
from preview import light
from test_office import agent, desk, lamp, on, put, sit

W, D, RISE = 14.0, 11.0, 3.7


# ---------- shell ----------
def wall(seq, kind, window, M, back, z=0.0):
    """c corner, s straight, w window, d door, e end; returns the window anchors."""
    x, n, out = 0.5, 0, []
    abc = "abc" if kind == "brick" else "ab"
    for s in seq:
        w = {"w": 2.0, "d": 1.5}.get(s, 0.5)
        name = {"w": "window_a", "d": "door_a", "e": "end_a" if back else "end_b"}.get(s) or f"straight_{abc[n % len(abc)]}"
        n += s == "s"
        A = put(f"{kind}_{name}", M=Matrix.Translation((0, 0, z)) @ M(x + w / 2))
        if s == "w":
            put(window, M=A["window_anchor"])
            out.append(A)
        x += w
    return out


def walls(kind, window, back, left, z=0.0):
    put(f"{kind}_corner_a", z=z)
    return (wall(back, kind, window, lambda c: xf((c, 0, 0)), True, z)
            + wall(left, kind, window, lambda c: xf((0, -c, 0), (0, 0, 90)), False, z))


def floor(pick, z=0.0, depth=D):
    for i in range(int(W)):
        for j in range(int(depth)):
            n = pick(i, j)
            if n in ("polished_concrete", "wood_planks"):
                n += "_" + "abc"[(i + 2 * j) % 3]
            put(n, i + 0.5, -j - 0.5, 90 * ((i * 7 + j * 3) % 4) if "concrete" in n or "carpet" in n else 0, z)


def glass(kind, x0, y0, x1, y1, doors=(), z=0.0):
    L, a = math.hypot(x1 - x0, y1 - y0), math.atan2(y1 - y0, x1 - x0)
    n, i = round(L / 0.5), 0
    while i < n:
        w = 2 if i in doors else 1
        t = (i + w / 2) * 0.5
        put(f"{kind}_door_a" if w == 2 else f"{kind}_panel_a", x0 + math.cos(a) * t, y0 + math.sin(a) * t, math.degrees(a), z)
        i += w
    for x, y in ((x0, y0), (x1, y1)):
        put(f"{kind}_corner_a", x, y, 0, z)


def sills(anchors, seed=0):
    r = random.Random(seed)
    for w in anchors:
        for j in (1, 2, 3):
            if r.random() < 0.6:
                on(r.choice(["succulent_a", "succulent_b", "book_stack_a", "cactus_small_a", "flower_vase_a", "desk_clock_a", "mug_b"]), w[f"surface_{j}"], r.uniform(-30, 30))


# ---------- groups ----------
def kitchen(x, y=-0.17, z=0.0):
    """Along the back wall, 3.6 m wide from x."""
    d = y - 0.33
    put("fridge_a", x + 0.3, d, z=z)
    C = put("counter_a", x + 1.55, d, z=z)
    S = put("sink_a", x + 2.98, d, z=z)
    if "teapot_anchor" in C:
        on("teapot_stove_a", C["teapot_anchor"])
    A = [v for k, v in sorted(C.items()) if k.startswith("surface")]
    for a, n in zip(A, ("tray_a", "sugar_bowl_a", "coffee_machine_a")):
        on(n, a)
    put("tiled_wall_a", x + 1.6, y, z=z + 1.0)
    return C, S


def meeting(x, y, rot, who, table="meeting_table_a", chair="meeting_chair_a", z=0.0):
    A = put(table, x, y, rot, z)
    for i, k in enumerate(sorted((k for k in A if k.startswith("chair")), key=lambda k: int(k.split("_")[1]))):
        s = put(chair, M=A[k])
        if i in who:
            b, c, f = who[i]
            sit(s["seat_anchor"], c, f, b)
    things = ["papers_a", "laptop_a", "mug_a", "notebook_a", "tablet_a", "mug_b", "papers_a", "water_bottle_a"]
    for i, k in enumerate(sorted(k for k in A if k.startswith("surface"))):
        on(things[i % 8], A[k], 35 * i)


def work(x, y, rot, seed, who=None, clip="write", frame=0, kind=None, chair=None, z=0.0):
    """Desk with chair; z lifts it to the upper floor."""
    r = random.Random(seed)
    T.BASE = z
    desk(kind or r.choice(["desk_a", "desk_b"]), x, y, rot, seed, chair or r.choice(["office_chair_a", "office_chair_b"]), who, clip, frame)
    T.BASE = 0.0


def lounge(x, y, rug, sofa="sofa_a", table="coffee_table_a", rot=0, z=0.0, who=None):
    put(rug, x, y, 0, z + 0.001, scale=1.15)
    R = Matrix.Rotation(math.radians(rot), 3, "Z")
    at = lambda dx, dy: (R @ Vector((dx, dy, 0)))[:2]
    p = at(0, 1.45)
    F = put(sofa, x + p[0], y + p[1], rot, z)
    seats = [F[k] for k in sorted(F) if k.startswith("seat")]
    for i, (b, c, f) in (who or {}).items():
        sit(seats[i], c, f, b)
    K = put(table, x, y, rot, z)
    for a, n in zip([v for k, v in sorted(K.items()) if k.startswith("surface") and v.translation.z > z + 0.3], ("book_stack_b", "mug_a", "tablet_a", "flower_vase_a")):
        on(n, a, 25)
    for n, q, a in (("armchair_a", at(-2.0, -0.35), 78), ("armchair_b", at(2.0, -0.35), -72)):
        put(n, x + q[0], y + q[1], a + rot, z)


def the_cat(clip, frame, M):
    kit_objs = T.load(f"{T.PLAIN}/decor/leisure/office_cat.glb")
    rig = next(o for o in kit_objs if o.type == "ARMATURE")
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    rig.animation_data.action = None
    fn, n, _ = cat.CLIPS[clip]
    cat.CatPoser(rig).key(1, **fn(frame / n))
    bpy.context.scene.frame_set(1)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in kit_objs:
        if o.type == "MESH" and not o.name.startswith("Icosphere"):
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
            q = bpy.data.objects.new("cat", me)
            q.matrix_world = M @ o.matrix_world
            T.SCENE.objects.link(q)
    for o in kit_objs:
        bpy.data.objects.remove(o)


def trophies(x, y, z, rot):
    A = put("trophy_shelf_a", x, y, rot, z)
    for i in range(1, 11):
        if i not in (4, 9):
            on(["trophy_cup_a", "trophy_star_a", "trophy_rocket_a"][i % 3], A[f"trophy_{i}"])


wall_item = lambda n, x, z: put(n, x, -0.17, 0, z)
left_item = lambda n, y, z: put(n, 0.17, y, 90, z)
stand = lambda b, clip, f, x, y, rot, z=0.0: agent(b, clip, f, xf((x, y, z), (0, 0, rot)))


# ---------- the three offices ----------
def garden():
    """Scandinavian office on a lawn, morning sun."""
    put("garden_a", W / 2, -D / 2)
    floor(lambda i, j: "tiles_a" if i < 5 and j < 3 else "wood_planks")
    sills(walls("plaster", "tall_plain_a", "s" * 11 + "wswswse", "sswssswssssssse"), 1)
    kitchen(0.75)
    put("stool_a", 1.7, -1.75)
    put("stool_a", 2.5, -1.9)
    stand("google", "drink_tea", 70, 3.6, -1.75, 150)
    # work area
    put("round_a", 9.2, -4.9, 0, 0.001, scale=1.2)
    for i, x in enumerate((6.6, 8.75, 10.9)):
        work(x, -1.75, 180, 10 + i, [None, "anthropic", "openai"][i], "code", 9 * i, "desk_a")
        work(x, -2.75, 0, 20 + i, ["google", None, "anthropic"][i], "read", 22, "desk_b")
    put("bookshelf_a", 5.2, -0.42)
    put("bookshelf_b", 13.3, -2.6, -90)
    put("fiddle_leaf_a", 13.3, -0.8)
    # meeting room
    glass("wood", 0.15, -4.6, 5.15, -4.6, doors=(6,))
    glass("wood", 5.15, -4.6, 5.15, -10.6, doors=(2,))
    put("shag_a", 2.6, -7.7, 90, 0.001, scale=1.7)
    meeting(2.6, -7.7, 90, {1: ("anthropic", "meeting_listen", 40), 2: ("openai", "meeting_listen", 100), 5: ("google", "write", 20), 6: ("anthropic", "sit_idle", 60)})
    left_item("wall_screen_a", -9.2, 1.75)
    stand("openai", "assign_talk", 45, 0.85, -7.0, 40)
    put("monstera_b", 0.75, -10.3)
    put("rubber_plant_a", 4.5, -5.2)
    # lounge
    lounge(9.4, -8.3, "jute_a", who={1: ("anthropic", "sit_idle", 90)})
    put("floor_lamp_a", 7.5, -6.7)
    put("side_table_a", 11.1, -6.7)
    put("olive_tree_a", 12.9, -6.5)
    put("palm_b", 6.1, -10.0)
    put("floor_cushion_a", 8.6, -10.0)
    put("pouf_a", 10.1, -10.1)
    put("chess_set_a", 11.6, -10.1, 15)
    put("cabinet_a", 13.4, -8.8, -90)
    the_cat("cat_sleep", 20, xf((9.6, -9.75, 0), (0, 0, 60)))
    stand("google", "walk", 5, 6.6, -7.2, 90)
    wall_item("framed_arches_a", 5.2, 2.65)
    left_item("wall_tapestry_a", -4.2, 1.55)
    put("tote_bag_a", 6.0, -4.3, 20)
    put("recycling_bins_a", 4.4, -3.9, 180)
    return dict(sun=(3.4, (50, 0, 55), "#ffe9cc"), sky=("#bcd4ee", 0.75), view=((7, -5.5, 0.6), 19.8))


def waterside():
    """Colourful studio on a quay, bright midday."""
    put("waterside_a", W / 2, -D / 2)
    floor(lambda i, j: "carpet_a" if i >= 9 and j < 5 else "polished_concrete")
    sills(walls("painted", "arched_a", "swsswsswsswssse", "swssw" + "s" * 9 + "e"), 4)
    # lead office, right corner
    glass("dark", 9.0, -0.15, 9.0, -5.15, doors=(6,))
    glass("dark", 9.0, -5.15, 14.0, -5.15)
    work(11.6, -2.1, 180, 3, "openai", "run_wait", 40, "desk_lead_a", "office_chair_a")
    put("armchair_b", 12.8, -4.0, -150)
    put("armchair_a", 10.4, -4.1, 160)
    put("cabinet_b", 13.4, -1.9, -90)
    put("fiddle_leaf_a", 9.6, -0.8)
    # work area
    put("runner_a", 4.4, -4.05, 0, 0.001, scale=1.3)
    for i, x in enumerate((2.0, 4.3, 6.6)):
        work(x, -1.6, 180, 30 + i, ["google", None, "anthropic"][i], "write", 9 * i, "desk_a")
        work(x, -2.62, 0, 40 + i, [None, "openai", None][i], "code", 22, "desk_b")
    put("bookshelf_b", 8.65, -2.6, -90)
    put("whiteboard_stand_a", 7.9, -4.6, -30)
    stand("anthropic", "think", 30, 7.2, -5.5, 30)
    # meeting
    put("round_a", 2.7, -7.6, 0, 0.001, scale=1.6)
    meeting(2.7, -7.6, 0, {0: ("google", "sit_idle", 40), 2: ("anthropic", "meeting_listen", 60), 4: ("openai", "write", 11)}, "meeting_table_b", "meeting_chair_b")
    left_item("kanban_board_a", -8.0, 1.75)
    put("bamboo_a", 0.8, -10.3)
    # play and rest
    lounge(9.6, -8.2, "stripe_a", "sofa_b", "coffee_table_b", who={0: ("google", "sit_idle", 100), 2: ("openai", "sit_idle", 20)})
    put("table_football_a", 6.0, -9.4, 20)
    stand("anthropic", "done_jump", 17, 5.5, -8.35, 20)
    put("bean_bag_a", 12.9, -9.7, -40)
    put("bean_bag_a", 8.0, -10.2, 200)
    put("arcade_a", 13.3, -6.0, -90)
    put("floor_lamp_b", 12.0, -6.0)
    put("record_player_a", 7.9, -6.6, 0, 0.0)
    put("skateboard_a", 6.9, -7.4, 60)
    put("cactus_a", 5.0, -10.4)
    put("monstera_a", 13.2, -7.6)
    left_item("dartboard_a", -6.6, 1.75)
    wall_item("neon_bolt_a", 6.5, 2.3)
    the_cat("cat_walk", 5, xf((4.6, -5.4, 0), (0, 0, 70)))
    return dict(sun=(3.6, (44, 0, 30), "#fff3dc"), sky=("#b4d6ea", 0.8), view=((7, -5.5, 0.6), 19.8))


def upper_edge(depth, x0):
    """Slab front, posts and railing of the upper floor (picture only)."""
    c, f = bpy.data.materials["coping"], bpy.data.materials["frame"]
    T.box((W + 0.1, 0.16, 0.3), (W / 2, -depth - 0.08, RISE - 0.15), c, c)
    T.box((0.16, depth, 0.3), (W + 0.08, -depth / 2, RISE - 0.15), c, c)
    for x in (4.7, 9.4, W - 0.1):
        T.box((0.14, 0.14, RISE - 0.3), (x, -depth - 0.02, (RISE - 0.3) / 2), f, f)
    n = round((W - x0) / 0.14)
    for i in range(n + 1):
        T.box((0.018, 0.018, 0.95), (x0 + (W - x0) * i / n, -depth - 0.05, RISE + 0.475), f, f)
    T.box((W - x0, 0.05, 0.04), ((W + x0) / 2, -depth - 0.05, RISE + 0.96), f, f)
    m = round(depth / 0.14)
    for i in range(m + 1):
        T.box((0.018, 0.018, 0.95), (W + 0.03, -depth * i / m, RISE + 0.475), f, f)
    T.box((0.05, depth, 0.04), (W + 0.03, -depth / 2, RISE + 0.96), f, f)


def city():
    """Dark executive office on two floors above the city, evening."""
    U = 5
    put("city_a", W / 2, -D / 2)
    floor(lambda i, j: "tiles_a" if i >= 9 and j < 3 else "herringbone_a")
    floor(lambda i, j: "carpet_a" if i < 7 else "herringbone_a", RISE, U)
    A = walls("wood_panel", "loft_grid_a", "swsswsswsswssse", "sswssw" + "s" * 8 + "e")
    A += walls("wood_panel", "loft_grid_a", "swsswsswsswssse", "sswsse", RISE)
    sills(A, 7)
    upper_edge(U, 1.6)
    put("straight_a", 0.95, -U - 2.42)
    stand("google", "report_walk", 7, 0.95, -3.9, 180, RISE)
    # ground floor, below the upper floor
    kitchen(9.6)
    put("stool_a", 10.6, -1.9)
    put("stool_a", 11.6, -1.9)
    stand("anthropic", "drink_tea", 70, 12.6, -2.0, -10)
    for i, x in enumerate((3.0, 5.6)):
        work(x, -2.0, 180, 50 + i, ["openai", "anthropic"][i], "write", 9 * i, ["desk_a", "desk_b"][i])
        work(x, -3.05, 0, 55 + i, [None, "google"][i], "code", 9, ["desk_b", "desk_a"][i])
    put("bookshelf_a", 7.9, -0.45)
    for x in (3.0, 5.6, 8.2, 11.2):
        put("pendant_a", x, -2.6, 0, RISE - 0.1)
    # ground floor, open part
    put("kilim_a", 4.6, -7.6, 0, 0.001, scale=1.25)
    meeting(4.7, -7.7, 0, {0: ("anthropic", "meeting_listen", 40), 1: ("openai", "write", 12), 3: ("google", "sit_idle", 30), 5: ("anthropic", "sit_idle", 90)})
    lounge(10.4, -8.1, "stripe_a", who={0: ("openai", "sit_idle", 20)})
    put("floor_lamp_a", 8.5, -6.2)
    put("palm_a", 13.2, -6.2)
    put("fern_a", 7.4, -10.3)
    put("monstera_a", 2.4, -10.3)
    put("rubber_plant_a", 13.3, -10.3)
    put("side_table_a", 12.2, -6.6)
    the_cat("cat_sit", 40, xf((8.0, -9.5, 0), (0, 0, 50)))
    # upper floor: lead office and desks
    glass("dark", 7.0, -0.15, 7.0, -4.65, doors=(5,), z=RISE)
    put("round_a", 4.0, -2.4, 0, RISE + 0.001, scale=1.3)
    work(4.0, -2.0, 180, 60, "anthropic", "read", 30, "desk_lead_a", "office_chair_a", RISE)
    put("armchair_a", 5.2, -3.9, 170, RISE)
    put("cabinet_a", 5.6, -0.5, 0, RISE)
    put("floor_lamp_b", 6.5, -1.2, 0, RISE)
    put("fiddle_leaf_a", 0.8, -0.8, 0, RISE)
    for i, x in enumerate((9.0, 11.6)):
        work(x, -1.9, 180, 70 + i, ["google", None][i], "code", 9 * i, "desk_b", None, RISE)
        work(x, -2.95, 0, 75 + i, [None, "openai"][i], "write", 9, "desk_a", None, RISE)
    put("bookshelf_b", 7.9, -0.45, 0, RISE)
    put("olive_tree_a", 13.3, -0.8, 0, RISE)
    put("snake_plant_a", 13.4, -4.4, 0, RISE)
    trophies(12.9, -0.17, RISE + 1.6, 0)
    wall_item("neon_idea_code_a", 12.9, RISE + 2.75)
    for x in (2.0, 5.0, 8.5, 11.5):
        lamp((x, -7.5, 3.2), 26)
    return dict(sun=(5, (56, 0, 150), "#ffcf9e"), fill=(2.6, (38, 0, 40), "#ffeedd"), sky=("#a99bb8", 1.0), view=((7, -5.2, 1.9), 23.5))


STYLE = {"garden": "scandinavian", "waterside": "colourful_studio", "city": "dark_executive"}


def main(name, out, width=1000, samples=40, *close):
    kit.reset()
    T.SCENE = bpy.context.scene.collection
    T.load_library(STYLE[name])
    o = globals()[name]()
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    b = w.node_tree.nodes["Background"]
    b.inputs[0].default_value, b.inputs[1].default_value = (*lin(o["sky"][0]), 1), o["sky"][1]
    e, r, c = o["sun"]
    light("SUN", e, r, lin(c), 0.015)
    if "fill" in o:
        e, r, c = o["fill"]
        light("SUN", e, r, lin(c), 0.7)
    T.fix_materials()
    c, span = o.get("view", ((7, -5.5, 0.4), 21.5))
    if close:
        c, span = close[:3], close[3]
    T.render(out, int(width), int(samples), c, span)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], *(float(x) for x in sys.argv[3:]))
