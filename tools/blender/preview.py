"""Contact sheet of the models in one module, for checking while modelling.
python preview.py <module> <out.png> [name filter ...]     (module.models() -> [Model])"""
import importlib
import math
import os
import sys

import bpy
from mathutils import Vector

import kit
from glb import TEXTURES
from kit import lin


def textured(name, d):
    """Preview / render material with the shared texture set."""
    m = kit.blender_material(name, d)
    nt = m.node_tree
    if nt.nodes.get("done"):
        return m
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

    def new(t, **kw):
        n = nt.nodes.new(t)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def img(n, data):
        t = new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(TEXTURES, n + ".webp"), check_existing=True)
        if data:
            t.image.colorspace_settings.name = "Non-Color"
        return t

    def mul(a, c):
        x = new("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
        x.inputs[0].default_value = 1
        nt.links.new(a, x.inputs[6])
        nt.links.new(c, x.inputs[7]) if hasattr(c, "links") else setattr(x.inputs[7], "default_value", c)
        return x.outputs[2]

    vc = new("ShaderNodeVertexColor", layer_name="Color", name="done")
    c = mul(vc.outputs[0], (*lin(d["color"]), 1))
    if d["tex"]:
        c = mul(c, img(d["tex"] + "_color", False).outputs[0])
        p = os.path.join(TEXTURES, d["tex"])
        if os.path.exists(p + "_normal.webp"):
            nm = new("ShaderNodeNormalMap")
            nm.inputs[0].default_value = d["nrm"]
            nt.links.new(img(d["tex"] + "_normal", True).outputs[0], nm.inputs[1])
            nt.links.new(nm.outputs[0], b.inputs["Normal"])
        if os.path.exists(p + "_orm.webp"):
            sp = new("ShaderNodeSeparateColor")
            nt.links.new(img(d["tex"] + "_orm", True).outputs[0], sp.inputs[0])
            for i, k in ((1, "Roughness"), (2, "Metallic")):
                x = new("ShaderNodeMath", operation="MULTIPLY")
                x.inputs[1].default_value = d["rough"] if i == 1 else d["metal"]
                nt.links.new(sp.outputs[i], x.inputs[0])
                nt.links.new(x.outputs[0], b.inputs[k])
    if d.get("nmap"):
        nm = new("ShaderNodeNormalMap")
        nt.links.new(img(d["nmap"], True).outputs[0], nm.inputs[1])
        nt.links.new(nm.outputs[0], b.inputs["Normal"])
    nt.links.new(c, b.inputs["Base Color"])
    if d.get("emit"):
        b.inputs["Emission Color"].default_value = (*lin(d["emit"]), 1)
        b.inputs["Emission Strength"].default_value = d.get("emit_strength", 1)
        if d.get("emit_tex"):
            nt.links.new(img(d["emit_tex"] + "_color", False).outputs[0], b.inputs["Emission Color"])
    b.inputs["Alpha"].default_value = d.get("alpha", 1)
    b.inputs["Coat Weight"].default_value = d.get("coat", 0)
    return m


def cycles(w, h, samples, path):
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 6
    s.render.resolution_x, s.render.resolution_y = w, h
    s.render.filepath = path
    return s


def iso_camera(center, width, yaw=45, pitch=35.264):
    c = bpy.data.cameras.new("cam")
    c.type = "ORTHO"
    c.ortho_scale = width
    c.clip_end = 500
    o = bpy.data.objects.new("cam", c)
    a, p = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p)))
    o.location = Vector(center) + d * 60
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)
    bpy.context.scene.camera = o
    return o


def light(kind, energy, rot, color=(1, 1, 1), size=0.05):
    l = bpy.data.lights.new("l", kind)
    l.energy, l.color = energy, color
    l.angle = size
    o = bpy.data.objects.new("l", l)
    o.rotation_euler = [math.radians(a) for a in rot]
    bpy.context.scene.collection.objects.link(o)


def fit(cam, aspect, margin=1.04):
    """Move and scale the camera so that every model fills the picture."""
    bpy.context.view_layer.update()
    R = cam.matrix_world.to_3x3()
    P = [R.transposed() @ (o.matrix_world @ Vector(c)) for o in bpy.data.objects if o.type == "MESH" and o.parent for c in o.bound_box]
    lo, hi = (Vector([f(p[i] for p in P) for i in range(3)]) for f in (min, max))
    cam.location = R @ Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, hi.z + 30))
    cam.data.ortho_scale = max(hi.x - lo.x, (hi.y - lo.y) * aspect) * margin


def sheet(models, out, px=1500, samples=24, yaw=28):
    """Rows of models on a floor; wall items hang on small backing panels."""
    kit.reset()
    x = y = rowd = 0.0
    limit = max(3.0, math.sqrt(sum((m.size()[1][0] - m.size()[0][0] + .3) * (m.size()[1][1] - m.size()[0][1] + .3) for m in models)) * 1.5)
    maxx = 0
    for m in models:
        lo, hi = m.size()
        w, d = hi[0] - lo[0] + 0.3, hi[1] - lo[1] + 0.3
        if x + w > limit and x > 0:
            x, y, rowd = 0, y + rowd + 0.25, 0
        z = -lo[2] if m.placement == ["wall"] or m.placement == ["ceiling"] else 0
        for name in m.slim().used():
            textured(name, m.mats[name])
        m.build((x - lo[0], y + d - 0.15 - hi[1], z))
        x, rowd, maxx = x + w, max(rowd, d), max(maxx, x + w)
    if not os.environ.get("NOFLOOR"):
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.08 if models[0].type == "floor" else 0))
        bpy.context.object.data.materials.append(kit.blender_material("floor_preview", kit.mat("#b9b2a8", rough=0.8)))
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.8, 0.95, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    light("SUN", 3.2, (48, 0, 70), (1, 0.9, 0.78))
    fit(iso_camera((0, 0, 0), 1, yaw=yaw), 1 / 0.72)
    cycles(px, int(px * 0.72), samples, out)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    ms = importlib.import_module(sys.argv[1]).models()
    f = sys.argv[3:]
    ms = [m for m in ms if not f or any(k in m.name for k in f)]
    for m in ms:
        s = m.size()[1] - m.size()[0]
        print(f"{m.name:24s} tris {m.tris:6d}  size {s[0]:.2f} x {s[1]:.2f} x {s[2]:.2f}  anchors {[a for a, _ in m.anchors]}")
    sheet(ms, sys.argv[2], yaw=int(os.environ.get("YAW", 28)))
