"""Export and finish .glb files: raw Blender export -> Meshopt -> shared textures."""
import json
import os
import struct
import subprocess

import bpy

from kit import lin

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "../.."))
MODELS = os.path.join(ROOT, "assets/models")
TEXTURES = os.path.join(ROOT, "assets/textures")


def read(path):
    b = open(path, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20:20 + n]), b[20 + n:]


def write(path, js, rest):
    j = json.dumps(js, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 20 + len(j) + len(rest)))
        f.write(struct.pack("<I4s", len(j), b"JSON") + j + rest)


def finish(src, dst, mats, final_dir=None):
    """Attach materials (shared external WebP textures) and clean up node names."""
    js, rest = read(src)
    rel = os.path.relpath(TEXTURES, final_dir or os.path.dirname(dst)).replace(os.sep, "/")
    images, textures, used = [], [], set(js.get("extensionsUsed", []))

    def tex(name):
        uri = f"{rel}/{name}.webp"
        for i, im in enumerate(images):
            if im["uri"] == uri:
                return {"index": i}
        if not os.path.exists(os.path.join(TEXTURES, name + ".webp")):
            raise FileNotFoundError(name)
        images.append({"uri": uri, "mimeType": "image/webp", "name": name})
        textures.append({"sampler": 0, "name": name, "extensions": {"EXT_texture_webp": {"source": len(images) - 1}}})
        return {"index": len(images) - 1}

    for m in js.get("materials", []):
        d = mats[m["name"]]
        pbr = {"baseColorFactor": [*lin(d["color"]), d.get("alpha", 1.0)],
               "metallicFactor": d["metal"], "roughnessFactor": d["rough"]}
        out, ext = {"name": m["name"], "pbrMetallicRoughness": pbr}, {}
        if d["tex"]:
            pbr["baseColorTexture"] = tex(d["tex"] + "_color")
            if not d.get("color_only"):
                if os.path.exists(os.path.join(TEXTURES, d["tex"] + "_normal.webp")):
                    out["normalTexture"] = {**tex(d["tex"] + "_normal"), "scale": d["nrm"]}
                if os.path.exists(os.path.join(TEXTURES, d["tex"] + "_orm.webp")):
                    pbr["metallicRoughnessTexture"] = tex(d["tex"] + "_orm")
                    out["occlusionTexture"] = tex(d["tex"] + "_orm")
        if d.get("nmap"):                       # baked detail of one model, own UVs
            out["normalTexture"] = tex(d["nmap"])
        if d.get("alpha", 1) < 1:
            out["alphaMode"] = "BLEND"
        if d.get("double"):
            out["doubleSided"] = True
        if d.get("emit"):
            out["emissiveFactor"] = list(lin(d["emit"]))
            if d.get("emit_tex"):
                out["emissiveTexture"] = tex(d["emit_tex"] + "_color")
            if d.get("emit_strength", 1) != 1:
                ext["KHR_materials_emissive_strength"] = {"emissiveStrength": d["emit_strength"]}
        if d.get("coat"):
            ext["KHR_materials_clearcoat"] = {"clearcoatFactor": d["coat"], "clearcoatRoughnessFactor": 0.08}
        if ext:
            out["extensions"] = ext
            used |= set(ext)
        m.clear()
        m.update(out)
    if images:
        js["images"], js["textures"] = images, textures
        js["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        used.add("EXT_texture_webp")
        js["extensionsRequired"] = sorted(set(js.get("extensionsRequired", [])) | {"EXT_texture_webp"})
    if used:
        js["extensionsUsed"] = sorted(used)
    for group in ("nodes", "meshes"):
        for n in js.get(group, []):
            if "|" in n.get("name", ""):
                n["name"] = n["name"].split("|", 1)[1] if group == "nodes" else n["name"].replace("|", "_")
    js["asset"]["generator"] = "Agent Office tools/blender"
    write(dst, js, rest)


def export(file, mats, objects=None, compress=True, **kw):
    """Write assets/models/<file> from the current scene."""
    dst = os.path.join(MODELS, file)
    build = os.path.join(ROOT, "build")
    raw = os.path.join(build, "raw", file)
    os.makedirs(os.path.dirname(raw), exist_ok=True)
    args = dict(filepath=raw, export_format="GLB", export_apply=True, export_yup=True, export_cameras=False,
                export_lights=False, export_vertex_color="NAME", export_vertex_color_name="Color",
                export_materials="EXPORT", export_animations=False, export_extras=False)
    args.update(kw)
    bpy.ops.export_scene.gltf(**args)
    small = raw + ".opt.glb"
    if compress:
        subprocess.run(["node", os.path.join(HERE, "compress.mjs"), raw, small], check=True)
    finish(small if compress else raw, dst, mats)
    finish(raw, os.path.join(build, "plain", file), mats)      # uncompressed twin, for Blender renders
    print(f"{file}: {os.path.getsize(dst) / 1024:.0f} KB", flush=True)
