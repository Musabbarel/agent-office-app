"""Build every model file and assets/models/manifest.json.
python build_all.py              everything (3 worker processes)
python build_all.py plants rig   only files whose path contains one of the words
"""
import glob
import importlib
import json
import os
import subprocess
import sys

MODULES = ["agents", "architecture", "tea_kitchen", "fx"] + sorted(
    os.path.basename(f)[:-3] for f in glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), "*.py"))
    if os.path.basename(f).startswith(("furniture_", "decor")))


def jobs():
    import kit  # noqa: F401  (loads bpy first)
    out = ["agents/agent_rig.glb", "decor/leisure/office_cat.glb"]
    for m in MODULES:
        out += list(importlib.import_module(m).FILES)
    return out


def build(file):
    import kit
    import glb
    part = os.path.join(glb.ROOT, "build", "manifest", file.replace("/", "__") + ".json")
    os.makedirs(os.path.dirname(part), exist_ok=True)
    if file == "agents/agent_rig.glb":
        import agents
        import bpy
        ob = agents.build_rig()
        glb.export(file, agents.RIG_MATS, export_animations=True, export_animation_mode="ACTIONS", export_skins=True,
                   export_force_sampling=True, export_def_bones=False, export_optimize_animation_size=True,
                   export_anim_slide_to_zero=True)
        tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
        rec = [dict(name="agents/agent_rig", file=file, node=ob.name, type="agent_rig", style=None, variation=None,
                    size=[1.02, 0.85, 0.27], triangles=tris, placement=["floor"],
                    anchors=["label_anchor", "ring_anchor", "hand_l", "hand_r"],
                    clips=[dict(name=n, seconds=round(c[1] / 30, 3), loop=c[2]) for n, c in agents.CLIPS.items()], fps=30)]
    elif file == "decor/leisure/office_cat.glb":
        import cat
        tris = cat.build_cat()
        glb.export(file, cat.MATS, export_animations=True, export_animation_mode="ACTIONS", export_skins=True,
                   export_force_sampling=True, export_def_bones=False, export_optimize_animation_size=True,
                   export_anim_slide_to_zero=True)
        rec = [dict(name="decor/leisure/office_cat_a", file=file, node="office_cat_a", type="cat", style=None, variation="a",
                    size=cat.SIZE, triangles=tris, placement=["floor"], anchors=["label_anchor"],
                    clips=[dict(name=n, seconds=round(c[1] / 30, 3), loop=c[2]) for n, c in cat.CLIPS.items()], fps=30)]
    else:
        mod = next(m for m in map(importlib.import_module, MODULES) if file in m.FILES)
        kit.reset()
        models = mod.FILES[file]()
        mats = {}
        for m in models:
            m.slim()
            for s in m.used():
                if mats.setdefault(s, m.mats[s]) != m.mats[s]:
                    raise ValueError(f"{file}: two different materials named {s}")
            m.build()
        glb.export(file, mats)
        rec = [m.record(file) for m in models]
        if file.startswith("agents/"):
            for r in rec:
                r["variation"] = None
    json.dump(rec, open(part, "w"))


def manifest():
    import glb
    d = os.path.join(glb.ROOT, "build", "manifest")
    rec = [r for f in sorted(os.listdir(d)) for r in json.load(open(os.path.join(d, f)))]
    rec.sort(key=lambda r: r["name"])
    lines = ",\n".join("    " + json.dumps(r) for r in rec)
    with open(os.path.join(glb.MODELS, "manifest.json"), "w") as f:
        f.write('{\n  "version": 1,\n  "models": [\n' + lines + "\n  ]\n}\n")
    print(f"manifest: {len(rec)} models, {sum(r['triangles'] for r in rec)} triangles")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--one"]:
        for f in sys.argv[2:]:
            build(f)
        sys.exit()
    todo = [j for j in jobs() if not sys.argv[1:] or any(w in j for w in sys.argv[1:])]
    lanes = [todo[i::3] for i in range(3)]
    procs = [subprocess.Popen([sys.executable, __file__, "--one", *l]) for l in lanes if l]
    if any([p.wait() for p in procs]):
        sys.exit("build failed")
    manifest()
